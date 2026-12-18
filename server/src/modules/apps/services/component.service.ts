import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { isUUID } from 'class-validator';
import { EntityManager, In } from 'typeorm';
import { Component } from 'src/entities/component.entity';
import { Layout } from 'src/entities/layout.entity';
import { Page } from 'src/entities/page.entity';
import { EventHandler } from 'src/entities/event_handler.entity';
import { AppVersion } from 'src/entities/app_version.entity';
import { dbTransactionWrap } from 'src/helpers/database.helper';
import { EventsService } from './event.service';
import { LayoutData } from '../dto/component';
import { CreateEventHandlerDto } from '../dto/event';
import { APP_TYPES, LayoutDimensionUnits } from '../constants';
import { AppValidationService } from '@modules/app-validation/service';
import { lockForValidation } from '@modules/app-validation/lock';
import { ComponentWrite, LayoutWrite } from '@modules/app-validation/types';
import {
  IComponentsService,
  ComponentCreateContext,
  ComponentUpdateContext,
  ComponentDeleteContext,
  ComponentLayoutContext,
} from '../interfaces/services/IComponentService';
import { RequestContext } from '@modules/request-context/service';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { MODULES } from '@modules/app/constants/modules';
import { AppsRepository } from '../repository';
import * as _ from 'lodash';

const MODULE_CONTAINER_BOTTOM_PADDING = 10;

// Components whose list properties are sent whole by the editor; an incoming list replaces the stored one.
const WHOLE_ARRAY_TYPES = [
  'DropdownV2',
  'MultiselectV2',
  'PopoverMenu',
  'ModuleContainer',
  'Tabs',
  'Steps',
  'RadioButtonV2',
  'Tags',
  'TagsInput',
  'Navigation',
  'TreeSelect',
  'Cascader',
  'ButtonGroupV2',
];

// Pack components (built-in packs and custom component libraries) store every property as a plain value.
const PACK_TYPES = ['PackComponent', 'LibraryComponent'];

const CODE_PAGE_FLAGS = new Set<unknown>([true, 'true', '{{true}}']);

/** A component as a write will leave it: enough to tell a code page's root from anything else. */
export interface CodePageCandidate {
  id: string;
  type: string;
  parent?: string | null;
  properties?: unknown;
}

const hasCodePageFlag = (component: CodePageCandidate) =>
  PACK_TYPES.includes(component.type) &&
  CODE_PAGE_FLAGS.has((component.properties as { codePage?: { value?: unknown } } | null)?.codePage?.value);

/** A code page's root: a top-level pack or library component with `codePage` set. The only component a Code mode app holds. */
export const isCodePageRoot = (component: CodePageCandidate) => hasCodePageFlag(component) && !component.parent;

/** The ids of the writes that set `codePage` on a pack or library component: each would make it a code page's root. */
export function codePageRootIds(components: CodePageCandidate[]): string[] {
  return components.filter(hasCodePageFlag).map((component) => component.id);
}

/**
 * Why `components` cannot be stored in an app of `buildMode`, or null when they can. A visual app holds no code page;
 * a Code mode app holds nothing but its code pages' roots (its code draws everything else).
 */
export function buildModeRefusal(buildMode: string | null | undefined, components: CodePageCandidate[]) {
  if (buildMode === 'code') {
    const visual = components.find((component) => !isCodePageRoot(component));
    return visual
      ? {
          message: `Component ${visual.id} cannot be added: this app is built in Code mode, so its code draws every screen and it holds no visual components.`,
          code: 'VISUAL_COMPONENT_IN_CODE_APP',
          componentId: visual.id,
        }
      : null;
  }
  const [codePage] = codePageRootIds(components);
  return codePage
    ? {
        message: `Component ${codePage} cannot be a code page: this app is not built in Code mode.`,
        code: 'CODE_PAGE_IN_VISUAL_APP',
        componentId: codePage,
      }
    : null;
}

/** One definition column (properties, styles, ...) of a stored component with an update's values merged in: a deep
 *  merge, with arrays merged by position except where a component type sends them whole. */
export function mergeComponentDefinitionColumn(type: string, stored: unknown, incoming: unknown) {
  return _.mergeWith(stored, incoming, (objValue, srcValue) => {
    if ((type === 'Table' || type === 'Form' || type === 'KeyValuePair') && _.isArray(objValue)) {
      // Arrays are sent whole, so replace: merging keeps stored tail entries and resurrects deletions
      return srcValue;
    } else if (type === 'Form' && _.isObject(srcValue)) {
      // Handle Form component with object srcValue like JSONData & JSONSchema
      return srcValue;
    } else if (WHOLE_ARRAY_TYPES.includes(type) && _.isArray(objValue)) {
      return _.isArray(srcValue) ? srcValue : Object.values(srcValue);
    } else if (PACK_TYPES.includes(type) && _.isArray(objValue) && _.isArray(srcValue)) {
      // A pack's tabs, steps or rows come whole: merged by position, a removed item came back
      return srcValue;
    }
  });
}

/**
 * A stored component as an update request leaves it. A definition is merged into the stored columns and leaves type
 * and parent alone; without one, the request's fields replace the columns as sent.
 */
export function afterUpdate(
  stored: Pick<Component, 'id' | 'type' | 'parent' | 'properties'>,
  request: { definition?: { properties?: unknown }; type?: string; parent?: string | null; properties?: unknown }
): CodePageCandidate {
  if (request.definition) {
    const properties = request.definition.properties;
    return {
      id: stored.id,
      type: stored.type,
      parent: stored.parent,
      properties: properties
        ? // mergeWith writes into its first argument; the stored row stays as it was for the real merge.
          mergeComponentDefinitionColumn(stored.type, _.cloneDeep(stored.properties), properties)
        : stored.properties,
    };
  }
  const sent = (key: string) => Object.prototype.hasOwnProperty.call(request, key);
  return {
    id: stored.id,
    type: sent('type') ? request.type : stored.type,
    parent: sent('parent') ? request.parent : stored.parent,
    properties: sent('properties') ? request.properties : stored.properties,
  };
}

/** The geometry a layout save may write (the fields the create path sets); never `componentId`, `type` or `id`. */
const LAYOUT_GEOMETRY_FIELDS = [
  'top',
  'left',
  'width',
  'height',
  'widthPx',
  'fillWidth',
  'grow',
  'minWidthPx',
  'dimensionUnit',
] as const;

const pickLayoutGeometry = (layout: unknown): Partial<Layout> =>
  _.pick((layout ?? {}) as Partial<Layout>, LAYOUT_GEOMETRY_FIELDS);

/** Columns an update without a definition may write. Never `id`, `pageId`/`page`, `co_relation_id` or timestamps. */
const WRITABLE_COMPONENT_FIELDS: readonly string[] = [
  'name',
  'type',
  'parent',
  'properties',
  'styles',
  'general',
  'generalStyles',
  'validation',
  'displayPreferences',
];

/** Definition sections an update may merge, under the editor's names ('others' is stored as displayPreferences). */
const DEFINITION_SECTIONS: ReadonlySet<string> = new Set([
  'properties',
  'styles',
  'general',
  'generalStyles',
  'validation',
  'others',
  'displayPreferences',
]);

/**
 * Refuses an update diff that would write anything but the editable component columns. A definition is merged
 * section by section and the rest of the component object is ignored (the editor sends the whole component with
 * it); without a definition the component object is written as sent, so every key must be a writable column.
 */
function assertWritableComponentDiff(diff: Record<string, unknown>): void {
  for (const [componentId, entry] of Object.entries(diff)) {
    const component = (entry as { component?: unknown } | null)?.component;
    if (!_.isPlainObject(component)) {
      throw new BadRequestException(`Update for component ${componentId} must carry a component object`);
    }
    const { definition, ...fields } = component as Record<string, unknown>;
    const refused = definition
      ? Object.keys(definition).filter((section) => !DEFINITION_SECTIONS.has(section))
      : Object.keys(fields).filter((field) => !WRITABLE_COMPONENT_FIELDS.includes(field));
    if (refused.length) {
      throw new BadRequestException(`Component field cannot be updated: ${refused.join(', ')}`);
    }
  }
}

@Injectable()
export class ComponentsService implements IComponentsService {
  constructor(
    protected eventHandlerService: EventsService,
    private readonly abilityService: AbilityService,
    private readonly appsRepository: AppsRepository,
    protected readonly appValidationService: AppValidationService
  ) {}

  findOne(id: string): Promise<Component> {
    return dbTransactionWrap((manager: EntityManager) => {
      return manager.findOne(Component, { where: { id } });
    });
  }

  async findOneWithLayouts(id: string): Promise<Component> {
    return dbTransactionWrap(async (manager: EntityManager) => {
      const component = await manager
        .createQueryBuilder(Component, 'component')
        .leftJoinAndSelect('component.layouts', 'layout')
        .where('component.id = :id', { id })
        .getOne();

      if (!component) {
        throw new Error(`Component with id ${id} not found`);
      }

      return component;
    });
  }

  async create(componentDiff: object, pageId: string, appVersionId: string, skipHistoryCapture: boolean = false) {
    const componentIds = Object.keys(componentDiff);
    const historyUserId = (RequestContext.currentContext?.req as any)?.user?.id;

    const context = skipHistoryCapture
      ? null
      : await this.beforeComponentCreate(componentIds, pageId, appVersionId, componentDiff);

    const result = await dbTransactionWrap(async (manager: EntityManager) => {
      await this.createComponentsAndLayouts(componentDiff, pageId, appVersionId, manager);
      return {};
    });

    const operationTimestamp = Date.now();
    if (!skipHistoryCapture) {
      this.afterComponentCreate(context, componentDiff, pageId, appVersionId, historyUserId, operationTimestamp).catch(
        (err) => console.error('[AppHistory] Fire-and-forget afterComponentCreate failed:', err.message)
      );
    }
    return result;
  }

  /**
   * Create components using an external EntityManager (for use within existing transactions)
   * Use this when creating components within a transaction that has also created pages,
   * so both operations share the same transaction and can see each other's uncommitted changes.
   */
  async createWithManager(
    componentDiff: object,
    pageId: string,
    appVersionId: string,
    manager: EntityManager,
    skipHistoryCapture: boolean = false
  ): Promise<void> {
    const componentIds = Object.keys(componentDiff);
    const historyUserId = (RequestContext.currentContext?.req as any)?.user?.id;

    const context = skipHistoryCapture
      ? null
      : await this.beforeComponentCreate(componentIds, pageId, appVersionId, componentDiff);

    await this.createComponentsAndLayouts(componentDiff, pageId, appVersionId, manager);

    const operationTimestamp = Date.now();
    if (!skipHistoryCapture) {
      this.afterComponentCreate(context, componentDiff, pageId, appVersionId, historyUserId, operationTimestamp).catch(
        (err) => console.error('[AppHistory] Fire-and-forget afterComponentCreate failed:', err.message)
      );
    }
  }

  async update(componentDiff: object, appVersionId: string) {
    const componentIds = Object.keys(componentDiff);
    const historyUserId = (RequestContext.currentContext?.req as any)?.user?.id;

    const context = await this.beforeComponentUpdate(componentIds, appVersionId, componentDiff);

    const result = await dbTransactionWrap(async (manager: EntityManager) => {
      const result = await this.updateComponents(componentDiff, appVersionId, manager);
      if (result?.error) {
        return result;
      }
    });

    const operationTimestamp = Date.now();
    this.afterComponentUpdate(context, componentDiff, appVersionId, historyUserId, operationTimestamp).catch((err) =>
      console.error('[AppHistory] Fire-and-forget afterComponentUpdate failed:', err.message)
    );

    return result;
  }

  async delete(componentIds: string[], appVersionId: string, isComponentCut = false) {
    const historyUserId = (RequestContext.currentContext?.req as any)?.user?.id;
    const context = await this.beforeComponentDelete(componentIds, appVersionId);

    const result = await dbTransactionWrap(async (manager: EntityManager) => {
      const result = await this.deleteComponents(componentIds, appVersionId, isComponentCut, manager);
      if (result?.error) {
        return result;
      }
    });

    const operationTimestamp = Date.now();
    this.afterComponentDelete(context, componentIds, appVersionId, historyUserId, operationTimestamp).catch((err) =>
      console.error('[AppHistory] Fire-and-forget afterComponentDelete failed:', err.message)
    );

    return result;
  }

  async componentLayoutChange(
    componenstLayoutDiff: Record<string, { layouts: LayoutData; component?: { parent: string } }>,
    appVersionId: string,
    skipHistoryCapture: boolean = false
  ) {
    const historyUserId = (RequestContext.currentContext?.req as any)?.user?.id;

    const result = await dbTransactionWrap(async (manager: EntityManager) => {
      await this.appValidationService.check('layouts', this.layoutWritesFromDiff(componenstLayoutDiff), {
        appVersionId,
        manager,
      });

      const parentWrites = this.collectParentWritesFromDiff(componenstLayoutDiff);
      if (Object.keys(parentWrites).length > 0) {
        await this.assertParentsInVersion(Object.values(parentWrites), appVersionId, manager);
        await this.assertNoParentCycle(parentWrites, appVersionId, manager);
      }

      // For module apps, resolve ModuleContainer id to guard null parent writes
      const moduleContainerId = await this.resolveModuleContainerId(appVersionId, manager);

      for (const componentId in componenstLayoutDiff) {
        const doesComponentExist = await manager.findAndCount(Component, {
          where: { id: componentId, page: { appVersionId } },
        });

        if (doesComponentExist[1] === 0) {
          return {
            error: {
              message: `Component with id ${componentId} does not exist`,
            },
          };
        }

        const { layouts, component } = componenstLayoutDiff[componentId];

        for (const type in layouts) {
          const componentLayout = await manager.findOne(Layout, {
            where: { componentId, type },
          });

          if (componentLayout) {
            const layout = pickLayoutGeometry(layouts[type]);

            await manager.update(Layout, { id: componentLayout.id }, layout);
          }
        }

        //Handle parent change cases. component.parent can be undefined if the element is moved form container to canvas
        if (component) {
          let resolvedParent = component.parent;
          if (moduleContainerId && !resolvedParent) {
            const existing = await manager.findOne(Component, { where: { id: componentId }, select: ['id', 'type'] });
            if (existing?.type !== 'ModuleContainer') {
              resolvedParent = moduleContainerId;
            }
          }
          await manager.update(Component, { id: componentId }, { parent: resolvedParent });
        }
      }

      // A resize of the container itself is the builder's choice; moving its children is not.
      if (moduleContainerId && !(moduleContainerId in componenstLayoutDiff)) {
        await this.fitModuleContainerToChildren(moduleContainerId, manager);
      }
    });

    const operationTimestamp = Date.now();
    if (!skipHistoryCapture) {
      this.afterComponentLayoutChange(
        null,
        componenstLayoutDiff,
        appVersionId,
        historyUserId,
        operationTimestamp
      ).catch((err) => console.error('[AppHistory] Fire-and-forget afterComponentLayoutChange failed:', err.message));
    }

    return result;
  }

  async getAllComponents(pageId: string, externalManager?: EntityManager): Promise<Record<string, any>> {
    const byPage = await this.getAllComponentsForPages([pageId], externalManager);
    return byPage.get(pageId) ?? {};
  }

  async getAllComponentsForPages(
    pageIds: string[],
    externalManager?: EntityManager
  ): Promise<Map<string, Record<string, any>>> {
    if (pageIds.length === 0) return new Map();

    return dbTransactionWrap(async (manager: EntityManager) => {
      const rawComponents = await manager
        .createQueryBuilder(Component, 'component')
        .leftJoinAndSelect('component.layouts', 'layout')
        .where('component.pageId IN (:...pageIds)', { pageIds })
        .andWhere('layout.type IN (:...types)', {
          types: ['desktop', 'mobile'],
        })
        .orderBy('component.pageId', 'ASC')
        .addOrderBy('component.id', 'ASC')
        .addOrderBy('layout.updatedAt', 'DESC')
        .getMany();

      const { componentsByPage, layoutsNeedingMigration } = this.assembleComponentsByPage(rawComponents);

      if (layoutsNeedingMigration.length > 0) {
        await manager.save(Layout, layoutsNeedingMigration);
      }

      return componentsByPage;
    }, externalManager);
  }

  private assembleComponentsByPage(rawComponents: Component[]): {
    componentsByPage: Map<string, Record<string, any>>;
    layoutsNeedingMigration: Layout[];
  } {
    const componentsByPage = new Map<string, Record<string, any>>();
    const layoutsNeedingMigration: Layout[] = [];

    for (const component of rawComponents) {
      const normalisedLayouts = (component.layouts || [])
        .filter((l) => l && l.type)
        .map((layout) => {
          const next = { ...layout };
          if (next.dimensionUnit === LayoutDimensionUnits.PERCENT) {
            next.left = this.resolveGridPositionForComponent(next.left, next.type);
            next.dimensionUnit = LayoutDimensionUnits.COUNT;
            layoutsNeedingMigration.push(next);
          }
          return next;
        });

      const mostRecentLayouts = [...normalisedLayouts]
        .sort((a, b) => (b.updatedAt?.getTime() || 0) - (a.updatedAt?.getTime() || 0))
        .slice(0, 2);

      const transformed = this.createComponentWithLayout(component, mostRecentLayouts);
      const bucket = componentsByPage.get(component.pageId) ?? {};
      bucket[component.id] = transformed[component.id];
      componentsByPage.set(component.pageId, bucket);
    }

    return { componentsByPage, layoutsNeedingMigration };
  }

  transformComponentData(data: object): Component[] {
    const transformedComponents: Component[] = [];

    for (const componentId in data) {
      const componentData = data[componentId];

      const transformedComponent: Component = new Component();
      transformedComponent.id = componentId;
      // The component's identity across versions; never taken from the client, so a paste gets its own.
      transformedComponent.co_relation_id = randomUUID();
      transformedComponent.name = componentData.name;
      transformedComponent.type = componentData.type;
      transformedComponent.parent = componentData.parent || null;
      transformedComponent.properties = componentData.properties || {};
      transformedComponent.styles = componentData.styles || {};
      transformedComponent.validation = componentData.validation || {};
      transformedComponent.displayPreferences = componentData.others || null;
      transformedComponent.general = componentData.general || null;
      transformedComponent.generalStyles = componentData.generalStyles || null;

      transformedComponents.push(transformedComponent);
    }

    return transformedComponents;
  }

  /**
   * For module-type apps, resolves the ModuleContainer component id for the given version.
   * Returns null for non-module apps or if no ModuleContainer exists.
   */
  protected async resolveModuleContainerId(appVersionId: string, manager: EntityManager): Promise<string | null> {
    const appVersion = await manager.findOne(AppVersion, {
      where: { id: appVersionId },
      select: ['id', 'appId', 'homePageId'],
      relations: ['app'],
    });

    if (!appVersion?.app || appVersion.app.type !== APP_TYPES.MODULE) {
      return null;
    }

    const moduleContainer = await manager.findOne(Component, {
      where: {
        type: 'ModuleContainer',
        pageId: appVersion.homePageId,
      },
      select: ['id'],
    });

    return moduleContainer?.id ?? null;
  }

  createComponentWithLayout(componentData: Component, layoutData: Layout[] = []) {
    // Removed manager, it's not used here anymore for DB ops
    const { id, name, properties, styles, generalStyles, validation, parent, displayPreferences, general } =
      componentData;

    const layouts: Record<
      string,
      {
        top: number;
        left: number;
        width: number;
        height: number;
        widthPx?: number;
        fillWidth?: boolean;
        grow?: number;
        minWidthPx?: number;
        updatedAt: Date | null;
      }
    > = {};

    layoutData.forEach((layout) => {
      if (layout && layout.type) {
        const { type, top, left, width, height, widthPx, fillWidth, grow, minWidthPx, updatedAt } = layout;

        // Note: adjustedLeftValue logic will be handled BEFORE calling this function
        // so 'left' here is already the final desired value for the output.
        // `updatedAt` is exposed so the frontend can use it as a stack-order
        // tiebreaker for widgets sharing the same (top, left) — most recently
        // positioned widget renders at the bottom of the stack.
        layouts[type] = {
          top: top ?? 0,
          left: left ?? 0, // Use the already adjusted 'left' value
          width: width ?? 0,
          height: height ?? 0,
          updatedAt: updatedAt ?? null,
          ...(widthPx != null ? { widthPx } : {}),
          ...(fillWidth != null ? { fillWidth } : {}),
          ...(grow != null ? { grow } : {}),
          ...(minWidthPx != null ? { minWidthPx } : {}),
        };
      }
    });

    const componentWithLayout = {
      [id]: {
        component: {
          name,
          component: componentData.type,
          definition: {
            properties,
            styles,
            generalStyles,
            validation,
            general,
            others: displayPreferences,
          },
          parent,
        },
        layouts: {
          ...layouts,
        },
      },
    };

    return componentWithLayout;
  }

  resolveGridPositionForComponent(dimension: number, type: string): number {
    // const numberOfGrids = type === 'desktop' ? 43 : 12;
    const numberOfGrids = 43;
    return Math.round((dimension * numberOfGrids) / 100);
  }

  async batchOperations(
    batchOperations: {
      create?: { diff: object; pageId: string };
      update?: { diff: object };
      delete?: { diff: string[]; is_component_cut?: boolean };
      layout?: {
        diff: Record<string, { layouts: LayoutData; component?: { parent: string } }>;
      };
      events?: CreateEventHandlerDto[];
    },
    appVersionId: string
  ) {
    const result = await dbTransactionWrap(async (manager: EntityManager) => {
      const results: {
        created?: number;
        updated?: number;
        deleted?: number;
        layout?: number;
        events?: EventHandler[];
      } = {};

      // Handle create operation if present
      if (batchOperations.create) {
        const { diff, pageId } = batchOperations.create;
        await this.createComponentsAndLayouts(diff, pageId, appVersionId, manager);
        results.created = Object.keys(diff).length;
      }

      // Handle update operation if present
      if (batchOperations.update) {
        const { diff } = batchOperations.update;
        await this.updateComponents(diff, appVersionId, manager);
        results.updated = Object.keys(diff).length;
      }

      // Handle delete operation if present
      if (batchOperations.delete) {
        const { diff: componentIds, is_component_cut = false } = batchOperations.delete;
        await this.deleteComponents(componentIds, appVersionId, is_component_cut, manager);
        results.deleted = componentIds.length;
      }

      // Handle layout operation if present
      if (batchOperations.layout) {
        const { diff } = batchOperations.layout;
        // With `manager`, the lookup also sees components created earlier in this transaction.
        await this.appValidationService.check('layouts', this.layoutWritesFromDiff(diff), {
          appVersionId,
          manager,
        });
        await this.updateComponentLayouts(diff, appVersionId, manager);
        results.layout = Object.keys(diff).length;
      }

      // Handle events creation if present
      // skipValidation: true because components are created in the same transaction
      if (batchOperations.events && batchOperations.events.length > 0) {
        results.events = await this.eventHandlerService.createEventsInTransaction(
          batchOperations.events,
          appVersionId,
          manager,
          { skipValidation: true }
        );
      }

      return results;
    });

    // History capture is handled by EE override
    return result;
  }

  // Strips the `-<slot>` suffix (e.g. `-tab1`, `-header`, `-modal`) and returns
  // the bare component UUID. Mirrors the frontend getBaseParentId helper.
  private extractBaseParentId(parentId: string | null | undefined): string | null {
    if (!parentId) return null;
    const match = parentId.match(/([a-fA-F0-9-]{36})-(.+)/);
    return match ? match[1] : parentId;
  }

  // A create takes component ids from the request, and `save` updates a row whose id already exists: an id
  // used in another app version would move that component (and its layouts) into this one. Such an id is
  // refused. An id already in this version is left to the save as before (a retried create), since the
  // builder can edit this version anyway.
  protected async assertNewComponentIdsFree(
    ids: string[],
    appVersionId: string,
    manager: EntityManager
  ): Promise<void> {
    const uuids = _.uniq(ids.filter((id) => isUUID(id)));
    if (!uuids.length) return;
    const taken = await manager
      .createQueryBuilder(Component, 'component')
      .leftJoin('component.page', 'page')
      .where('component.id IN (:...uuids)', { uuids })
      .andWhere('(page.id IS NULL OR page.appVersionId != :appVersionId)', { appVersionId })
      .select('component.id', 'id')
      .getRawOne<{ id: string }>();
    if (taken) {
      const exc = new BadRequestException({
        message: `Component ${taken.id} already exists`,
        code: 'COMPONENT_ID_IN_USE',
      });
      (exc as BadRequestException & { code: string }).code = 'COMPONENT_ID_IN_USE';
      throw exc;
    }
  }

  // A parent a write sets must be a component of the version being edited. Values that are not
  // component ids (no UUID base) are left as they are.
  protected async assertParentsInVersion(
    parents: Array<string | null | undefined>,
    appVersionId: string,
    manager: EntityManager
  ): Promise<void> {
    const baseIds = _.uniq(
      parents.map((parent) => this.extractBaseParentId(parent)).filter((id): id is string => !!id && isUUID(id))
    );
    if (!baseIds.length) return;
    const found = await manager
      .createQueryBuilder(Component, 'component')
      .innerJoin('component.page', 'page')
      .where('component.id IN (:...baseIds)', { baseIds })
      .andWhere('page.appVersionId = :appVersionId', { appVersionId })
      .select('component.id', 'id')
      .getRawMany();
    if (found.length !== baseIds.length) {
      const exc = new BadRequestException({
        message: 'A parent component must belong to the app version being edited',
        code: 'PARENT_NOT_IN_VERSION',
      });
      // The exceptions filter forwards `code` from the exception itself; the editor reverts the move on it.
      (exc as BadRequestException & { code: string }).code = 'PARENT_NOT_IN_VERSION';
      throw exc;
    }
  }

  // Authoritative server-side cycle reject. Loads the (id, parent) graph for
  // the appVersion, overlays the proposed parent writes (and any in-flight
  // creations), and walks up from every affected node. Throws if any chain
  // closes back on itself. Pre-existing cycles unrelated to the write are
  // left intact — the import boundary's repairParentCycles handles those.
  protected async assertNoParentCycle(
    proposedParentById: Record<string, string | null | undefined>,
    appVersionId: string,
    manager: EntityManager,
    options: {
      newComponentParents?: Record<string, string | null | undefined>;
    } = {}
  ): Promise<void> {
    const affectedIds = Object.keys(proposedParentById);
    if (affectedIds.length === 0) return;

    // Serialize concurrent parent-mutating transactions for the same app
    // version. Without this, two parallel autosaves can each independently
    // read a cycle-free snapshot, each pass the walk below, and both commit —
    // producing a cycle the per-transaction guard cannot see. The transaction-
    // scoped advisory lock blocks the second transaction at this point until
    // the first commits, then it re-reads the now-current graph and rejects
    // cleanly. Lock is auto-released on COMMIT/ROLLBACK. hashtext returns
    // int4; collisions across distinct app versions are possible but harmless
    // (they'd just serialize against each other unnecessarily, no correctness
    // impact).
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [appVersionId]);

    const rows: { id: string; parent: string | null }[] = await manager
      .createQueryBuilder(Component, 'component')
      .leftJoin('component.page', 'page')
      .where('page.appVersionId = :appVersionId', { appVersionId })
      .select('component.id', 'id')
      .addSelect('component.parent', 'parent')
      .getRawMany();

    const parentById = new Map<string, string | null>();
    rows.forEach((row) => parentById.set(row.id, row.parent ?? null));

    const { newComponentParents = {} } = options;
    for (const [id, parent] of Object.entries(newComponentParents)) {
      parentById.set(id, parent ?? null);
    }
    for (const [id, parent] of Object.entries(proposedParentById)) {
      parentById.set(id, parent ?? null);
    }

    for (const id of affectedIds) {
      const visited = new Set<string>([id]);
      let next = this.extractBaseParentId(parentById.get(id));
      while (next) {
        if (next === id) {
          const exc = new BadRequestException({
            message: `Parent assignment for component ${id} would create a parent-child loop.`,
            code: 'PARENT_CYCLE_DETECTED',
            componentId: id,
          });
          (exc as any).code = 'PARENT_CYCLE_DETECTED';
          throw exc;
        }
        if (visited.has(next)) break;
        visited.add(next);
        next = this.extractBaseParentId(parentById.get(next));
      }
    }
  }

  // Pulls the proposed parent writes from a diff whose values may carry a
  // `component.parent` field (used by both updateComponents and the two
  // layout-update entry points).
  private collectParentWritesFromDiff(
    diff: Record<string, { component?: { parent?: string | null } }>
  ): Record<string, string | null | undefined> {
    const writes: Record<string, string | null | undefined> = {};
    for (const id in diff) {
      const candidate = diff[id]?.component;
      if (candidate && Object.prototype.hasOwnProperty.call(candidate, 'parent')) {
        writes[id] = candidate.parent ?? null;
      }
    }
    return writes;
  }

  // One validation write per (component, layout type) in a layout diff. `touched` lists the
  // fields the request sends, so the rules only judge what this save changes.
  private layoutWritesFromDiff(
    diff: Record<string, { layouts: LayoutData; component?: { parent?: string | null } }>
  ): LayoutWrite[] {
    const writes: LayoutWrite[] = [];
    for (const componentId in diff) {
      const layouts = diff[componentId]?.layouts ?? {};
      for (const key in layouts) {
        const layout = layouts[key] ?? {};
        writes.push({
          op: 'update',
          id: componentId,
          data: { componentId, type: layout.type ?? key, ...layout },
          touched: Object.keys(layout),
        });
      }
    }
    return writes;
  }

  // Validation writes for components this request creates, after module-parent resolution.
  private createWritesFromComponents(components: Component[], pageId: string): ComponentWrite[] {
    return components.map((c) => ({
      op: 'create',
      id: c.id,
      data: {
        name: c.name,
        type: c.type,
        pageId,
        parent: c.parent ?? null,
        properties: c.properties,
        styles: c.styles,
        general: c.general,
        generalStyles: c.generalStyles,
        validation: c.validation,
        displayPreferences: c.displayPreferences,
      },
    }));
  }

  // Validation writes for an update diff. `data` carries the request's values plus the stored
  // type and page (partial MCP updates don't send them); `touched` lists what the request
  // changes - `name` only when it differs from the stored row, since the editor's property
  // saves send the whole component and must not re-trip the name rules (or the name lock).
  // Definition sections arrive under the editor's names ('others'), stored under their
  // column names.
  private async updateWritesFromDiff(diff: Record<string, any>, manager: EntityManager): Promise<ComponentWrite[]> {
    const ids = Object.keys(diff);
    if (!ids.length) return [];
    const storedRows = await manager.find(Component, {
      where: { id: In(ids) },
      select: ['id', 'name', 'type', 'pageId', 'properties'],
    });
    const storedById = new Map(storedRows.map((row) => [row.id, row]));

    return ids.map((componentId) => {
      const request = diff[componentId]?.component ?? {};
      const stored = storedById.get(componentId);
      const touched: string[] = [];
      const data: Record<string, any> = {
        name: stored?.name,
        type: stored?.type,
        pageId: stored?.pageId,
      };

      for (const field of ['name', 'type', 'parent'] as const) {
        if (!(field in request)) continue;
        data[field] = request[field];
        if (field !== 'name' || request.name !== stored?.name) touched.push(field);
      }

      const definition = request.definition ?? {};
      for (const section of Object.keys(definition)) {
        const column = section === 'others' ? 'displayPreferences' : section;
        data[column] = definition[section];
        for (const key of Object.keys(definition[section] ?? {})) {
          touched.push(`${section}.${key}`);
        }
      }

      // The save's mergeWith keeps a stored `skipResolve` (render as-is, don't compile
      // {{ }}) unless the request overwrites it - mirror that for the checked entries, or
      // an update to a Custom Component's code would be judged as {{ }} code it is not.
      const storedProperties = (stored?.properties ?? {}) as Record<string, any>;
      for (const [key, entry] of Object.entries((data.properties ?? {}) as Record<string, any>)) {
        const storedFlag = storedProperties[key]?.skipResolve;
        if (_.isPlainObject(entry) && entry.skipResolve === undefined && storedFlag !== undefined) {
          data.properties = { ...data.properties, [key]: { ...entry, skipResolve: storedFlag } };
        }
      }

      return { op: 'update', id: componentId, data, touched } as ComponentWrite;
    });
  }

  // Common methods used by both the original methods and batch operations
  protected async createComponentsAndLayouts(
    diff: object,
    pageId: string,
    appVersionId: string,
    manager: EntityManager
  ) {
    const page = await manager.findOne(Page, {
      where: { appVersionId, id: pageId },
    });

    const newComponents = this.transformComponentData(diff);
    await this.assertNewComponentIdsFree(
      newComponents.map((component) => component.id),
      appVersionId,
      manager
    );

    // For module apps, enforce that components are parented to the ModuleContainer
    // instead of being placed on the root canvas (parent: null).
    const moduleContainerId = await this.resolveModuleContainerId(appVersionId, manager);
    if (moduleContainerId) {
      // A module cannot embed another module. The editor hides the Modules tab while
      // editing a module, but direct API/MCP callers bypass that client-side guard —
      // reject a ModuleViewer here so invalid module-in-module data can't be persisted.
      // Such data later surfaces as "Module not found" when the embedded reference
      // fails to resolve (the nested module is never bundled on export/import).
      const nestedModuleViewer = newComponents.find((component) => component.type === 'ModuleViewer');
      if (nestedModuleViewer) {
        const exc = new BadRequestException({
          message: `Component ${nestedModuleViewer.id} cannot be added because a module cannot contain another module.`,
          code: 'NESTED_MODULE_NOT_ALLOWED',
          componentId: nestedModuleViewer.id,
        });
        (exc as any).code = 'NESTED_MODULE_NOT_ALLOWED';
        throw exc;
      }

      for (const component of newComponents) {
        if (!component.parent && component.type !== 'ModuleContainer') {
          component.parent = moduleContainerId;
        }
      }
    }

    await this.assertFitsBuildMode(newComponents, appVersionId, manager);

    // Name lock before cycle lock - every component write path takes them in this order.
    // The overlay adds the components this request creates, so siblings can reference each
    // other as parents and in-batch duplicate names are caught.
    await lockForValidation(manager, 'component_name', appVersionId);
    await this.appValidationService.check('components', this.createWritesFromComponents(newComponents, pageId), {
      appVersionId,
      appType: moduleContainerId ? APP_TYPES.MODULE : undefined,
      manager,
      overlayComponents: newComponents.map((c) => ({
        id: c.id,
        name: c.name,
        type: c.type,
        parent: c.parent ?? null,
        pageId,
      })),
    });

    // Validate the proposed graph BEFORE inserting. New components overlay the
    // existing tree so a cycle introduced by a buggy paste/import gets caught
    // at the DB boundary even if the client guard was bypassed.
    const newComponentParents: Record<string, string | null> = {};
    newComponents.forEach((component) => {
      newComponentParents[component.id] = component.parent ?? null;
    });
    await this.assertNoParentCycle(newComponentParents, appVersionId, manager, {
      newComponentParents,
    });

    const componentLayouts = [];

    newComponents.forEach((component) => {
      component.page = page;
    });

    const savedComponents = await manager.save(Component, newComponents);

    savedComponents.forEach((component) => {
      const componentLayout = diff[component.id].layouts;

      if (componentLayout) {
        for (const type in componentLayout) {
          const layout = componentLayout[type];
          const newLayout = new Layout();
          newLayout.type = type;
          newLayout.top = layout.top;
          newLayout.left = layout.left;
          newLayout.width = layout.width;
          newLayout.height = layout.height;
          if (layout.widthPx != null) newLayout.widthPx = layout.widthPx;
          if (layout.fillWidth != null) newLayout.fillWidth = layout.fillWidth;
          if (layout.grow != null) newLayout.grow = layout.grow;
          if (layout.minWidthPx != null) newLayout.minWidthPx = layout.minWidthPx;
          newLayout.component = component;
          newLayout.dimensionUnit = LayoutDimensionUnits.COUNT;

          componentLayouts.push(newLayout);
        }
      }
    });

    // Upsert: check for existing layouts with the same (componentId, type) and update instead of insert
    const layoutsToInsert: Layout[] = [];
    for (const layout of componentLayouts) {
      const componentId = layout.component?.id ?? layout.componentId;
      if (componentId) {
        const existing = await manager.findOne(Layout, {
          where: { componentId, type: layout.type },
        });
        if (existing) {
          await manager.update(
            Layout,
            { id: existing.id },
            {
              top: layout.top,
              left: layout.left,
              width: layout.width,
              height: layout.height,
              widthPx: layout.widthPx,
              fillWidth: layout.fillWidth,
              grow: layout.grow,
              minWidthPx: layout.minWidthPx,
              dimensionUnit: layout.dimensionUnit,
            }
          );
        } else {
          layoutsToInsert.push(layout);
        }
      } else {
        layoutsToInsert.push(layout);
      }
    }
    if (layoutsToInsert.length > 0) {
      await manager.save(Layout, layoutsToInsert);
    }
    if (moduleContainerId) {
      await this.fitModuleContainerToChildren(moduleContainerId, manager);
    }
  }

  /** The build mode of the app that owns `appVersionId`. */
  async buildModeOf(appVersionId: string, manager: EntityManager): Promise<string | null> {
    const [app]: { build_mode: string }[] = await manager.query(
      'SELECT a.build_mode FROM apps a JOIN app_versions v ON v.app_id = a.id WHERE v.id = $1',
      [appVersionId]
    );
    return app?.build_mode ?? null;
  }

  /**
   * Refuses a write that would mix the two build modes: a code page in a visual app, or a visual component in a Code
   * mode app. The editor offers neither; the CLI, MCP, the API and the AI builder could. With the modes kept apart,
   * `apps.build_mode` alone says whether an app runs code, so app security and the editor never read components to
   * find out. `components` are as the write leaves them (an update's properties merged with the stored ones).
   */
  async assertFitsBuildMode(
    components: CodePageCandidate[],
    appVersionId: string,
    manager: EntityManager,
    buildMode?: string | null
  ) {
    if (!components.length) return;
    const refusal = buildModeRefusal(buildMode ?? (await this.buildModeOf(appVersionId, manager)), components);
    if (refusal) throw new BadRequestException(refusal);
  }

  /**
   * Grows the ModuleContainer so every direct child sits inside it; a child placed below its
   * bottom edge would be clipped from the module. Never shrinks it.
   */
  protected async fitModuleContainerToChildren(moduleContainerId: string, manager: EntityManager) {
    const children = await manager.find(Component, { where: { parent: moduleContainerId }, select: ['id'] });
    if (children.length === 0) return;
    const childLayouts = await manager.find(Layout, { where: { componentId: In(children.map((child) => child.id)) } });
    const containerLayouts = await manager.find(Layout, { where: { componentId: moduleContainerId } });
    for (const containerLayout of containerLayouts) {
      const bottoms = childLayouts
        .filter((layout) => layout.type === containerLayout.type)
        .map((layout) => (layout.top ?? 0) + (layout.height ?? 0));
      if (bottoms.length === 0) continue;
      const requiredHeight = Math.max(...bottoms) + MODULE_CONTAINER_BOTTOM_PADDING;
      if (requiredHeight > (containerLayout.height ?? 0)) {
        await manager.update(Layout, { id: containerLayout.id }, { height: requiredHeight });
      }
    }
  }

  protected async updateComponents(diff: object, appVersionId: string, manager: EntityManager) {
    assertWritableComponentDiff(diff as Record<string, unknown>);
    // Only an update without a definition writes `parent`; a definition save carries the
    // stored parent along with the rest of the component and leaves it alone.
    const writtenParents = Object.values(diff as Record<string, { component: Record<string, unknown> }>)
      .filter(({ component }) => !component.definition && Object.prototype.hasOwnProperty.call(component, 'parent'))
      .map(({ component }) => component.parent as string | null);
    await this.assertParentsInVersion(writtenParents, appVersionId, manager);

    // For module apps, resolve ModuleContainer id once for the entire batch
    const moduleContainerId = await this.resolveModuleContainerId(appVersionId, manager);

    const writes = await this.updateWritesFromDiff(diff as Record<string, any>, manager);
    // Name lock before cycle lock - same order as the create path. Only a real rename
    // needs it: the editor's property saves send the whole component, and serialising
    // every one of them would make two builders in one version wait on each other.
    if (writes.some((write) => write.touched?.includes('name'))) {
      await lockForValidation(manager, 'component_name', appVersionId);
    }
    await this.appValidationService.check('components', writes, {
      appVersionId,
      appType: moduleContainerId ? APP_TYPES.MODULE : undefined,
      manager,
    });

    const parentWrites = this.collectParentWritesFromDiff(diff as any);
    if (Object.keys(parentWrites).length > 0) {
      await this.assertNoParentCycle(parentWrites, appVersionId, manager);
    }

    let buildMode: string | null | undefined;
    for (const componentId in diff) {
      let { component } = diff[componentId];

      const doesComponentExist = await manager.findAndCount(Component, {
        where: { id: componentId, page: { appVersionId } },
      });

      if (doesComponentExist[1] === 0) {
        return {
          error: {
            message: `Component with id ${componentId} does not exist`,
          },
        };
      }

      const componentData: Component = await manager.findOne(Component, {
        where: { id: componentId, page: { appVersionId } },
      });

      const incomingProperties = component.definition?.properties;
      await this.assertFitsBuildMode(
        [afterUpdate(componentData, component)],
        appVersionId,
        manager,
        (buildMode ??= await this.buildModeOf(appVersionId, manager))
      );
      if (
        componentData.type === 'ModuleViewer' &&
        incomingProperties &&
        ('moduleAppId' in incomingProperties || 'moduleVersionId' in incomingProperties)
      ) {
        await this.assertModulePinPermission(componentData, incomingProperties);
      }

      const isComponentDefinitionChanged = component.definition ? true : false;

      if (isComponentDefinitionChanged) {
        const updatedDefinition = component.definition;
        const columnsUpdated = Object.keys(updatedDefinition);

        const newComponentsData = columnsUpdated.reduce((acc, column) => {
          const newColumnData = mergeComponentDefinitionColumn(
            componentData.type,
            componentData[column === 'others' ? 'displayPreferences' : column],
            updatedDefinition[column]
          );

          if (column === 'others') {
            acc['displayPreferences'] = newColumnData;
          } else {
            acc[column] = newColumnData;
          }

          return acc;
        }, {});

        await manager.update(Component, componentId, newComponentsData);
      } else {
        // For module apps, prevent null parent (except for ModuleContainer itself)
        if (moduleContainerId && Object.prototype.hasOwnProperty.call(component, 'parent') && !component.parent) {
          if (componentData.type !== 'ModuleContainer') {
            component = { ...component, parent: moduleContainerId };
          }
        }
        await manager.update(Component, componentId, _.pick(component, WRITABLE_COMPONENT_FIELDS));
      }
    }
  }

  // A ModuleViewer's version list is deliberately readable read-only by any builder who
  // can edit the parent app (see FeatureAbilityFactory's isEmbeddedInEditableParentApp
  // bypass) so the pinned version can be displayed. Persisting a pin change is a
  // different action and requires the caller to actually hold Build-with or Edit on the
  // referenced module — that check never happens upstream of this save path.
  private async assertModulePinPermission(
    componentData: Component,
    incomingProperties: Record<string, any>
  ): Promise<void> {
    const user = (RequestContext.currentContext?.req as any)?.user;
    if (!user) return;

    const coRelationId = incomingProperties.moduleAppId?.value ?? componentData.properties?.moduleAppId?.value;
    if (!coRelationId) return;

    const organizationId = user.organizationId || user.defaultOrganizationId;
    const moduleApp = await this.appsRepository.findOne({
      where: { co_relation_id: coRelationId, organizationId },
    });
    if (!moduleApp) {
      throw new ForbiddenException('You do not have permission to pin this module version');
    }

    const userPermissions = await this.abilityService.resourceActionsPermission(user, {
      organizationId,
      resources: [{ resource: MODULES.MODULES }],
    });

    if (userPermissions.isAdmin || userPermissions.isSuperAdmin) return;

    const modulePermissions = userPermissions[MODULES.MODULES];
    const hasPermission =
      !!modulePermissions?.isAllEditable ||
      !!modulePermissions?.isAllViewable ||
      !!modulePermissions?.editableAppsId?.includes(moduleApp.id) ||
      !!modulePermissions?.viewableAppsId?.includes(moduleApp.id);

    if (!hasPermission) {
      throw new ForbiddenException('You do not have permission to pin this module version');
    }
  }

  protected async deleteComponents(
    componentIds: string[],
    appVersionId: string,
    isComponentCut: boolean,
    manager: EntityManager
  ) {
    await this.appValidationService.check(
      'components',
      componentIds.map((id): ComponentWrite => ({ op: 'delete', id })),
      { appVersionId, manager }
    );

    const components = await manager.findBy(Component, {
      id: In(componentIds),
      page: { appVersionId },
    });

    if (!components.length) {
      return {
        error: {
          message: `Components with ids ${componentIds} do not exist`,
        },
      };
    }

    if (!isComponentCut) {
      components.forEach((component) => {
        this.eventHandlerService.cascadeDeleteEvents(component.id);
      });
    }

    // Delete only ids confirmed in scope above, not the raw caller-supplied list.
    await manager.delete(Component, { id: In(components.map((c) => c.id)) });
  }

  protected async updateComponentLayouts(
    layoutDiff: Record<string, { layouts: LayoutData; component?: { parent: string } }>,
    appVersionId: string,
    manager: EntityManager
  ) {
    const parentWrites = this.collectParentWritesFromDiff(layoutDiff);
    let moduleContainerId: string | null = null;
    if (Object.keys(parentWrites).length > 0) {
      await this.assertParentsInVersion(Object.values(parentWrites), appVersionId, manager);
      // Signature doesn't carry appVersionId, so resolve it from the first
      // component's page. Single extra query — only fires when re-parenting.
      const firstComponentId = Object.keys(layoutDiff)[0];
      const sampleComponent = await manager.findOne(Component, {
        where: { id: firstComponentId },
        relations: ['page'],
      });
      if (sampleComponent?.page?.appVersionId) {
        await this.assertNoParentCycle(parentWrites, sampleComponent.page.appVersionId, manager);
        moduleContainerId = await this.resolveModuleContainerId(sampleComponent.page.appVersionId, manager);
      }
    }

    for (const componentId in layoutDiff) {
      const doesComponentExist = await manager.findAndCount(Component, {
        where: { id: componentId, page: { appVersionId } },
      });

      if (doesComponentExist[1] === 0) {
        return {
          error: {
            message: `Component with id ${componentId} does not exist`,
          },
        };
      }

      const { layouts, component } = layoutDiff[componentId];

      for (const type in layouts) {
        const componentLayout = await manager.findOne(Layout, {
          where: { componentId, type },
        });

        if (componentLayout) {
          const layout = pickLayoutGeometry(layouts[type]);

          await manager.update(Layout, { id: componentLayout.id }, layout);
        }
      }

      // Handle parent change cases. component.parent can be undefined if the element is moved from container to canvas
      if (component) {
        let resolvedParent = component.parent;
        if (moduleContainerId && !resolvedParent) {
          const existing = await manager.findOne(Component, { where: { id: componentId }, select: ['id', 'type'] });
          if (existing?.type !== 'ModuleContainer') {
            resolvedParent = moduleContainerId;
          }
        }
        await manager.update(Component, { id: componentId }, { parent: resolvedParent });
      }
    }
  }

  /**
   * Hook called before component creation - override in EE to capture state for history
   */
  protected async beforeComponentCreate(
    componentIds: string[],
    pageId: string,
    appVersionId: string,
    componentDiff: object
  ): Promise<ComponentCreateContext | null> {
    return null; // No-op in CE
  }

  /**
   * Hook called after component creation - override in EE to queue history
   */
  protected async afterComponentCreate(
    context: ComponentCreateContext | null,
    componentDiff: object,
    pageId: string,
    appVersionId: string,
    userId?: string,
    operationTimestamp?: number
  ): Promise<void> {
    // No-op in CE
  }

  /**
   * Hook called before component update - override in EE to capture state for history
   */
  protected async beforeComponentUpdate(
    componentIds: string[],
    appVersionId: string,
    componentDiff: object
  ): Promise<ComponentUpdateContext | null> {
    return null; // No-op in CE
  }

  /**
   * Hook called after component update - override in EE to queue history
   */
  protected async afterComponentUpdate(
    context: ComponentUpdateContext | null,
    componentDiff: object,
    appVersionId: string,
    userId?: string,
    operationTimestamp?: number
  ): Promise<void> {
    // No-op in CE
  }

  /**
   * Hook called before component deletion - override in EE to capture state for history
   */
  protected async beforeComponentDelete(
    componentIds: string[],
    appVersionId: string
  ): Promise<ComponentDeleteContext | null> {
    return null; // No-op in CE
  }

  /**
   * Hook called after component deletion - override in EE to queue history
   */
  protected async afterComponentDelete(
    context: ComponentDeleteContext | null,
    componentIds: string[],
    appVersionId: string,
    userId?: string,
    operationTimestamp?: number
  ): Promise<void> {
    // No-op in CE
  }

  /**
   * Hook called before layout change - override in EE to capture state for history
   */
  protected async beforeComponentLayoutChange(
    componentIds: string[],
    appVersionId: string,
    layoutDiff: Record<string, { layouts: LayoutData; component?: { parent: string } }>
  ): Promise<ComponentLayoutContext | null> {
    return null; // No-op in CE
  }

  /**
   * Hook called after layout change - override in EE to queue history
   */
  protected async afterComponentLayoutChange(
    context: ComponentLayoutContext | null,
    layoutDiff: Record<string, { layouts: LayoutData; component?: { parent: string } }>,
    appVersionId: string,
    userId?: string,
    operationTimestamp?: number
  ): Promise<void> {
    // No-op in CE
  }
}
