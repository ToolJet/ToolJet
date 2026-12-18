import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { EntityManager, Not } from 'typeorm';
import { Page, PageType } from '@entities/page.entity';
import { App } from '@entities/app.entity';
import { ComponentsService } from './component.service';
import { CreatePageDto, UpdatePageDto } from '../dto/page';
import { dbTransactionWrap } from 'src/helpers/database.helper';
import { repairParentCycles } from 'src/helpers/parent_cycle.helper';
import { EventsService } from './event.service';
import { Component } from 'src/entities/component.entity';
import { Layout } from 'src/entities/layout.entity';
import { deduplicateLayoutsByType } from 'src/helpers/layout.helper';
import { EventHandler } from 'src/entities/event_handler.entity';
import { updateEntityReferences } from 'src/helpers/import_export.helpers';
import {
  isChildOfSlottedParent,
  remapFlexContainerChildOrder,
} from '@modules/versions/helpers/version-copy-parent.helper';
import { PageHelperService } from './page.util.service';
import * as _ from 'lodash';
import * as uuid from 'uuid';
import { AppVersion } from '@entities/app_version.entity';
import {
  IPageService,
  PageCreateContext,
  PageUpdateContext,
  PageDeleteContext,
  PageReorderContext,
  DeletePageOptions,
} from '../interfaces/services/IPageService';
import { RequestContext } from '@modules/request-context/service';
import { TransactionLogger } from '@modules/logging/service';
import { LicensePageService } from '@modules/licensing/interfaces/IService';
import { AppValidationService } from '@modules/app-validation/service';
import { lockForValidation } from '@modules/app-validation/lock';
import { PageWrite } from '@modules/app-validation/types';
import { assertVariableDefinitionMap } from '@helpers/variable-definition-map.helper';

/** Page columns a page update may write; identity, ownership and timestamp columns are not among them. */
const WRITABLE_PAGE_KEYS: ReadonlySet<string> = new Set([
  'name',
  'handle',
  'index',
  'disabled',
  'hidden',
  'icon',
  'autoComputeLayout',
  'pageGroupIndex',
  'pageGroupId',
  'isPageGroup',
  'url',
  'openIn',
  'type',
  'pageHeader',
  'pageFooter',
  'variables',
  'targetCorelationId',
  'groupByFolder',
]);

function assertWritablePageDiff(diff: unknown): void {
  if (!_.isPlainObject(diff)) throw new BadRequestException('diff must be an object');
  const refused = Object.keys(diff as object).filter((key) => !WRITABLE_PAGE_KEYS.has(key));
  if (refused.length) throw new BadRequestException(`Page field cannot be updated: ${refused.join(', ')}`);
}

@Injectable()
export class PageService implements IPageService {
  constructor(
    protected componentsService: ComponentsService,
    protected pageHelperService: PageHelperService,
    protected eventHandlerService: EventsService,
    protected readonly transactionLogger: TransactionLogger,
    protected readonly appValidationService: AppValidationService,
    protected readonly licensePageService: LicensePageService
  ) {}

  protected toPageWrite(op: 'create' | 'update', page: Page): PageWrite {
    return {
      op,
      id: page.id,
      data: {
        name: page.name,
        handle: page.handle,
        index: page.index,
        hidden: page.hidden,
        disabled: page.disabled,
        isPageGroup: page.isPageGroup,
        pageGroupId: page.pageGroupId,
        type: page.type,
      },
    };
  }

  /**
   * A create takes the page id from the request, and `save` updates a row whose id already exists: an id used
   * in another app version would move that page, with its components, into this one. Such an id is refused.
   */
  protected async assertPageIdFree(manager: EntityManager, appVersionId: string, pageId: string): Promise<void> {
    if (!pageId) return;
    if (await manager.existsBy(Page, { id: pageId, appVersionId: Not(appVersionId) })) {
      const exc = new BadRequestException({ message: `Page ${pageId} already exists`, code: 'PAGE_ID_IN_USE' });
      (exc as BadRequestException & { code: string }).code = 'PAGE_ID_IN_USE';
      throw exc;
    }
  }

  /**
   * An "Add ToolJet app" nav item may not link to the app it sits in. Targets are stored as the
   * app's co_relation_id, which every branch row of one app shares, so this also catches a link
   * to another branch's copy of the same app.
   */
  protected async assertNotLinkedToOwnApp(
    manager: EntityManager,
    appVersionId: string,
    page: Pick<Page, 'type' | 'targetCorelationId'>
  ): Promise<void> {
    if (page.type !== PageType.APP || !page.targetCorelationId) return;
    const host = await manager
      .createQueryBuilder(App, 'app')
      .innerJoin(AppVersion, 'av', 'av.app_id = app.id')
      .where('av.id = :appVersionId', { appVersionId })
      .andWhere('app.co_relation_id = :targetCorelationId', { targetCorelationId: page.targetCorelationId })
      .select('app.id', 'id')
      .getRawOne<{ id: string }>();
    if (host) {
      throw new BadRequestException('A navigation item cannot link to the app it is in');
    }
  }

  protected async assertSingleAllAppsItem(
    manager: EntityManager,
    appVersionId: string,
    page: Pick<Page, 'type'> & Partial<Pick<Page, 'id'>>
  ): Promise<void> {
    if (page.type !== PageType.ALL_APPS) return;
    // Share the page-write lock so concurrent creates and scope changes cannot both pass.
    await lockForValidation(manager, 'page_handle', appVersionId);
    const duplicate = await manager.findOne(Page, {
      where: {
        appVersionId,
        type: PageType.ALL_APPS,
        ...(page.id ? { id: Not(page.id) } : {}),
      },
      select: ['id'],
    });
    if (duplicate) {
      throw new BadRequestException('Only one All released apps navigation item is allowed per app version');
    }
  }

  /**
   * Hook called before page creation - override in EE to capture state for history
   */
  protected async beforePageCreate(
    pageData: CreatePageDto,
    appVersionId: string,
    organizationId: string
  ): Promise<PageCreateContext | null> {
    return null; // No-op in CE, EE overrides
  }

  /**
   * Hook called after page creation - override in EE to queue history
   */
  protected async afterPageCreate(
    context: PageCreateContext | null,
    createdPage: Page,
    appVersionId: string,
    userId?: string,
    operationTimestamp?: number
  ): Promise<void> {
    // No-op in CE, EE overrides to capture history
  }

  /**
   * Hook called before page update - override in EE to capture state for history
   */
  protected async beforePageUpdate(pageId: string, diff: any, appVersionId: string): Promise<PageUpdateContext | null> {
    return null; // No-op in CE, EE overrides
  }

  /**
   * Hook called after page update - override in EE to queue history
   */
  protected async afterPageUpdate(
    context: PageUpdateContext | null,
    diff: any,
    appVersionId: string,
    userId?: string,
    operationTimestamp?: number
  ): Promise<void> {
    // No-op in CE, EE overrides to capture history
  }

  /**
   * Hook called before page deletion - override in EE to capture state for history
   */
  protected async beforePageDelete(pageId: string, appVersionId: string): Promise<PageDeleteContext | null> {
    return null; // No-op in CE, EE overrides
  }

  /**
   * Hook called after page deletion - override in EE to queue history
   */
  protected async afterPageDelete(
    context: PageDeleteContext | null,
    pageId: string,
    appVersionId: string,
    userId?: string,
    operationTimestamp?: number
  ): Promise<void> {
    // No-op in CE, EE overrides to capture history
  }

  /**
   * Hook called before page reorder - override in EE to capture state for history
   */
  protected async beforePageReorder(
    diff: any,
    appVersionId: string,
    organizationId: string
  ): Promise<PageReorderContext | null> {
    return null; // No-op in CE, EE overrides
  }

  /**
   * Hook called after page reorder - override in EE to queue history
   */
  protected async afterPageReorder(
    context: PageReorderContext | null,
    diff: any,
    appVersionId: string,
    userId?: string,
    operationTimestamp?: number
  ): Promise<void> {
    // No-op in CE, EE overrides to capture history
  }

  /**
   * Hook called before page clone - override in EE to capture state for history
   */
  protected async beforePageClone(
    pageId: string,
    appVersionId: string,
    organizationId: string
  ): Promise<PageCreateContext | null> {
    return null; // No-op in CE, EE overrides
  }

  /**
   * Hook called after page clone - override in EE to queue history
   */
  protected async afterPageClone(
    context: PageCreateContext | null,
    clonedPages: Page[],
    appVersionId: string,
    userId?: string,
    operationTimestamp?: number
  ): Promise<void> {
    // No-op in CE, EE overrides to capture history
  }

  async findPagesForVersion(appVersionId: string, manager?: EntityManager): Promise<Page[]> {
    const allPages = await this.pageHelperService.fetchPages(appVersionId, manager);
    const pageIds = allPages.map((p) => p.id);
    const componentsByPage = await this.componentsService.getAllComponentsForPages(pageIds, manager);
    return allPages.map((page) => {
      delete page.appVersionId;
      return { ...page, components: componentsByPage.get(page.id) ?? {}, restricted: false };
    }) as unknown as Page[];
  }

  async findOne(id: string): Promise<Page> {
    return dbTransactionWrap((manager) => {
      return manager.findOne(Page, { where: { id } });
    });
  }

  async createPage(page: CreatePageDto, appVersionId: string, organizationId: string): Promise<Page> {
    assertVariableDefinitionMap(page?.variables, 'variables');
    const historyUserId = (RequestContext.currentContext?.req as any)?.user?.id;
    const context = await this.beforePageCreate(page, appVersionId, organizationId);

    const result = await dbTransactionWrap(async (manager) => {
      const newPage = await this.pageHelperService.preparePageObject(page, appVersionId, organizationId);
      await this.assertPageIdFree(manager, appVersionId, newPage.id);
      await this.assertNotLinkedToOwnApp(manager, appVersionId, newPage);
      await this.assertSingleAllAppsItem(manager, appVersionId, newPage);
      await lockForValidation(manager, 'page_handle', appVersionId);
      await this.appValidationService.check('pages', [this.toPageWrite('create', newPage)], {
        appVersionId,
        organizationId,
        manager,
      });
      const savedPage = await manager.save(Page, newPage);
      await this.licensePageService.validatePages(manager, appVersionId, organizationId, !!savedPage.isPageGroup);
      return savedPage;
    });

    const operationTimestamp = Date.now();
    this.afterPageCreate(context, result, appVersionId, historyUserId, operationTimestamp).catch((err) =>
      console.error('[AppHistory] Fire-and-forget afterPageCreate failed:', err.message)
    );

    return result;
  }

  async clonePage(pageId: string, appVersionId: string, organizationId: string) {
    const historyUserId = (RequestContext.currentContext?.req as any)?.user?.id;
    const context = await this.beforePageClone(pageId, appVersionId, organizationId);

    let clonedPage: Page | null = null;

    await dbTransactionWrap(async (manager) => {
      const pageToClone = await manager.findOne(Page, {
        where: { id: pageId, appVersionId },
      });

      if (!pageToClone) {
        throw new NotFoundException('Page not found');
      }

      let pageName = `${pageToClone.name} (copy)`;
      let pageHandle = `${pageToClone.handle}-copy`;

      const allPages = await manager.find(Page, { where: { appVersionId } });

      const pageNameORHandleExists = allPages.filter((page) => {
        return page.name.includes(pageName) || page.handle.includes(pageHandle);
      });

      if (pageNameORHandleExists.length > 0) {
        pageName = `${pageToClone.name} (copy ${pageNameORHandleExists.length})`;
        pageHandle = `${pageToClone.handle}-copy-${pageNameORHandleExists.length}`;
      }

      const newPage = new Page();
      newPage.name = pageName;
      newPage.handle = pageHandle;
      newPage.index = pageToClone.index + 1;
      newPage.appVersionId = appVersionId;
      newPage.autoComputeLayout = true;
      newPage.type = pageToClone.type;
      newPage.icon = pageToClone.icon || 'IconFile';
      newPage.openIn = pageToClone.openIn;
      newPage.appId = pageToClone.appId;
      newPage.targetCorelationId = pageToClone.targetCorelationId;
      newPage.groupByFolder = pageToClone.groupByFolder;
      newPage.url = pageToClone.url;
      newPage.disabled = pageToClone.disabled;
      newPage.hidden = pageToClone.hidden;
      newPage.pageHeader = pageToClone.pageHeader;
      newPage.pageFooter = pageToClone.pageFooter;
      newPage.variables = pageToClone.variables;

      await lockForValidation(manager, 'page_handle', appVersionId);
      await this.appValidationService.check('pages', [this.toPageWrite('create', newPage)], {
        appVersionId,
        organizationId,
        manager,
      });

      await this.assertSingleAllAppsItem(manager, appVersionId, newPage);
      clonedPage = await manager.save(newPage);
      await this.licensePageService.validatePages(manager, appVersionId, organizationId, false);

      await this.clonePageEventsAndComponents(pageId, clonedPage.id, manager);

      const pages = await this.findPagesForVersion(appVersionId, manager);
      const events = await this.eventHandlerService.findEventsForVersion(appVersionId, manager);

      return { pages, events };
    });

    const operationTimestamp = Date.now();
    if (clonedPage) {
      this.afterPageClone(context, [clonedPage], appVersionId, historyUserId, operationTimestamp).catch((err) =>
        console.error('[AppHistory] Fire-and-forget afterPageClone failed:', err.message)
      );
    }

    // Fetch pages and events after transaction completes
    const pages = await this.findPagesForVersion(appVersionId);
    const events = await this.eventHandlerService.findEventsForVersion(appVersionId);

    return { pages, events };
  }

  async clonePageEventsAndComponents(pageId: string, clonePageId: string, manager?: EntityManager) {
    const parseParentIdAndSuffix = (parentIdString: string) => {
      if (!parentIdString) {
        return { baseId: null, suffix: null };
      }
      const match = parentIdString.match(/([a-fA-F0-9-]{36})-(.+)/);
      if (match) {
        return { baseId: match[1], suffix: match[2] };
      }
      return { baseId: parentIdString, suffix: null };
    };

    const isChildOfHeaderOrFooter = (componentParentId: string) => {
      if (!componentParentId) return false;
      return componentParentId.endsWith('-header') || componentParentId.endsWith('-footer');
    };

    const isSpecialParentType = (originalComponent, allOriginalComponents = [], componentParentId = undefined) => {
      if (componentParentId) {
        const { baseId } = parseParentIdAndSuffix(componentParentId);
        if (!baseId) return false;

        const parentComponent = allOriginalComponents.find((comp) => comp.id === baseId);

        if (parentComponent) {
          return (
            isChildOfSlottedParent(componentParentId, allOriginalComponents) ||
            parentComponent.type === 'Kanban' ||
            isChildOfHeaderOrFooter(componentParentId)
          );
        }
      }
      return false;
    };

    return dbTransactionWrap(async (manager: EntityManager) => {
      const pageComponents = await manager.find(Component, {
        where: { pageId },
      });

      // Heal any pre-existing parent-child cycle on the source page before
      // cloning. Otherwise the clone preserves the cycle verbatim through the
      // ID remap and the new page is born corrupt.
      const { repairedIds } = repairParentCycles(pageComponents);
      if (repairedIds.length > 0) {
        this.transactionLogger.warn(
          `[page-clone] Repaired ${repairedIds.length} parent-child cycle(s) on source page ${pageId}. ` +
            `Components bubbled to canvas root: ${repairedIds.join(', ')}`
        );
      }

      const pageEvents = await this.eventHandlerService.findAllEventsWithSourceId(pageId);
      const componentsIdMap = {};
      const mappingsToUpdate = [];
      const clonedComponents: Component[] = [];
      const newComponentLayouts: Layout[] = [];

      for (const component of pageComponents) {
        const newComponentId = uuid.v4();
        componentsIdMap[component.id] = newComponentId;
      }

      await Promise.all(
        pageComponents.map(async (component) => {
          const newComponentId = componentsIdMap[component.id];

          // Git stores one file per co_relation_id — an inherited one makes the clone overwrite its source on push.
          const newComponent = manager.create(Component, {
            ...component,
            id: newComponentId,
            pageId: clonePageId,
            parent: null,
            co_relation_id: randomUUID(),
            createdAt: undefined,
            updatedAt: undefined,
          });
          Object.assign(newComponent, {
            name: component.name,
            type: component.type,
            pageId: clonePageId,
            properties: component.properties,
            styles: component.styles,
            validation: component.validation,
            general: component.general,
            generalStyles: component.generalStyles,
            displayPreferences: component.displayPreferences,
          });

          clonedComponents.push(newComponent);

          if (component?.properties?.buttonToSubmit?.value) {
            mappingsToUpdate.push({
              component: newComponent,
              pathToUpdate: 'properties.buttonToSubmit.value',
              oldId: component.properties.buttonToSubmit.value,
            });
          }

          const componentLayouts = await manager.find(Layout, {
            where: { componentId: component.id },
          });
          // Deduplicate layouts by type to prevent duplicate layout rows from propagating
          const uniqueLayouts = deduplicateLayoutsByType(componentLayouts);
          const clonedLayouts = uniqueLayouts.map((layout) =>
            manager.create(Layout, {
              ...layout,
              id: undefined, // Let TypeORM generate a new ID
              componentId: newComponent.id,
              co_relation_id: undefined,
              updatedAt: undefined,
            })
          );
          newComponentLayouts.push(...clonedLayouts);

          const clonedComponentEvents = await this.eventHandlerService.findAllEventsWithSourceId(component.id);
          const clonedEvents = clonedComponentEvents.map((event) => {
            const eventDefinition = updateEntityReferences(event.event, componentsIdMap);

            if (eventDefinition?.actionId === 'control-component' && eventDefinition?.componentId) {
              eventDefinition.componentId = componentsIdMap[eventDefinition.componentId];
            }
            if (
              (eventDefinition?.actionId == 'show-modal' || eventDefinition?.actionId === 'hide-modal') &&
              eventDefinition?.modal
            ) {
              eventDefinition.modal = componentsIdMap[eventDefinition.modal];
            }
            if (eventDefinition?.actionId === 'set-table-page' && eventDefinition?.table) {
              eventDefinition.table = componentsIdMap[eventDefinition.table];
            }

            const clonedEvent = new EventHandler();
            clonedEvent.event = eventDefinition;
            clonedEvent.index = event.index;
            clonedEvent.name = event.name;
            clonedEvent.sourceId = newComponent.id;
            clonedEvent.target = event.target;
            clonedEvent.appVersionId = event.appVersionId;

            return clonedEvent;
          });
          await manager.save(EventHandler, clonedEvents);
        })
      );

      await Promise.all(
        mappingsToUpdate.map(async (itemToUpdate) => {
          const { component, pathToUpdate: path, oldId } = itemToUpdate;
          const newId = componentsIdMap[oldId];
          if (newId) {
            _.set(component, path, newId);
          }
        })
      );

      await Promise.all(
        pageEvents.map(async (event) => {
          const eventDefinition = updateEntityReferences(event.event, componentsIdMap);

          if (eventDefinition?.actionId === 'control-component' && eventDefinition?.componentId) {
            eventDefinition.componentId = componentsIdMap[eventDefinition.componentId];
          }
          if (
            (eventDefinition?.actionId == 'show-modal' || eventDefinition?.actionId === 'hide-modal') &&
            eventDefinition?.modal
          ) {
            eventDefinition.modal = componentsIdMap[eventDefinition.modal];
          }
          if (eventDefinition?.actionId == 'set-table-page' && eventDefinition?.table) {
            eventDefinition.table = componentsIdMap[eventDefinition.table];
          }

          const clonedEvent = new EventHandler();
          clonedEvent.event = eventDefinition;
          clonedEvent.index = event.index;
          clonedEvent.name = event.name;
          clonedEvent.sourceId = clonePageId;
          clonedEvent.target = event.target;
          clonedEvent.appVersionId = event.appVersionId;

          await manager.save(EventHandler, clonedEvent);
        })
      );

      for (const component of clonedComponents) {
        const originalComponent = pageComponents.find((c) => componentsIdMap[c.id] === component.id);
        if (!originalComponent) {
          console.error(`Original component not found for cloned component ID: ${component.id}`);
          continue;
        }

        let parentId = originalComponent.parent ? originalComponent.parent : null;

        if (parentId) {
          // Preserve virtual container parents (canvas-header, canvas-footer) as-is
          // These are not UUID-based and should not be remapped
          if (parentId !== 'canvas-header' && parentId !== 'canvas-footer') {
            const isParentIdSuffixed = isSpecialParentType(originalComponent, pageComponents, parentId);

            if (isParentIdSuffixed) {
              const { baseId: originalBaseParentId, suffix: originalParentSuffix } = parseParentIdAndSuffix(parentId);
              const mappedBaseParentId = componentsIdMap[originalBaseParentId];

              if (mappedBaseParentId) {
                parentId = `${mappedBaseParentId}-${originalParentSuffix}`;
              } else {
                parentId = null;
              }
            } else {
              parentId = componentsIdMap[parentId];
            }
          }
        }
        component.parent = parentId;
      }

      for (const component of clonedComponents) {
        // FlexContainer childOrder holds raw child ids (not a {{...}} binding); remap after
        // the full componentsIdMap is built so flex-child order survives page clone (#5153).
        remapFlexContainerChildOrder(component, componentsIdMap);
      }

      await manager.save(clonedComponents);
      await manager.save(newComponentLayouts);

      const [clonedPage] = await manager.find(Page, {
        where: { id: clonePageId },
        select: ['id', 'variables'],
      });
      if (clonedPage?.variables && Object.keys(clonedPage.variables).length > 0) {
        await manager.update(
          Page,
          { id: clonePageId },
          {
            variables: updateEntityReferences(clonedPage.variables, componentsIdMap),
          }
        );
      }
    }, manager);
  }

  async reorderPages(diff: any, appVersionId: string, organizationId: string) {
    const historyUserId = (RequestContext.currentContext?.req as any)?.user?.id;
    const context = await this.beforePageReorder(diff, appVersionId, organizationId);

    const reorderWrites: PageWrite[] = Object.entries(diff?.diff ?? {}).map(([pageId, change]: [string, any]) => ({
      op: 'update',
      id: pageId,
      data: { index: change?.index, pageGroupId: change?.pageGroupId },
      touched: Object.keys(change ?? {}),
    }));
    await this.appValidationService.check('pages', reorderWrites, { appVersionId, organizationId });

    const result = await this.pageHelperService.reorderPages(diff, appVersionId, organizationId);

    const operationTimestamp = Date.now();
    this.afterPageReorder(context, diff, appVersionId, historyUserId, operationTimestamp).catch((err) =>
      console.error('[AppHistory] Fire-and-forget afterPageReorder failed:', err.message)
    );

    return result;
  }

  async updatePage(pageUpdates: UpdatePageDto, appVersionId: string) {
    assertWritablePageDiff(pageUpdates.diff);
    if (Object.keys(pageUpdates.diff).length > 1) {
      throw new Error('Can not update multiple pages');
    }
    assertVariableDefinitionMap(pageUpdates.diff?.variables, 'diff.variables');

    const historyUserId = (RequestContext.currentContext?.req as any)?.user?.id;
    const context = await this.beforePageUpdate(pageUpdates.pageId, pageUpdates.diff, appVersionId);

    const result = await dbTransactionWrap(async (manager: EntityManager) => {
      // Scoped to the version being edited: another version's page id is a 404, not a hit.
      const currentPage = await manager.findOne(Page, {
        where: { id: pageUpdates.pageId, appVersionId },
      });

      if (!currentPage) {
        throw new NotFoundException('Page not found');
      }
      const touched = Object.keys(pageUpdates.diff);
      if (touched.includes('targetCorelationId') || touched.includes('type')) {
        await this.assertNotLinkedToOwnApp(manager, appVersionId, { ...currentPage, ...pageUpdates.diff });
      }
      if (touched.includes('type')) {
        await this.assertSingleAllAppsItem(manager, appVersionId, { ...currentPage, ...pageUpdates.diff });
      }
      if (touched.includes('handle')) await lockForValidation(manager, 'page_handle', appVersionId);
      await this.appValidationService.check(
        'pages',
        [{ ...this.toPageWrite('update', { ...currentPage, ...pageUpdates.diff } as Page), touched }],
        { appVersionId, manager }
      );
      return manager.update(Page, pageUpdates.pageId, pageUpdates.diff);
    });

    const operationTimestamp = Date.now();
    this.afterPageUpdate(context, pageUpdates.diff, appVersionId, historyUserId, operationTimestamp).catch((err) =>
      console.error('[AppHistory] Fire-and-forget afterPageUpdate failed:', err.message)
    );

    return result;
  }

  async deletePage(
    pageId: string,
    appVersionId: string,
    editingVersion: AppVersion,
    deleteAssociatedPages: boolean = false,
    organizationId: string
  ) {
    const historyUserId = (RequestContext.currentContext?.req as any)?.user?.id;
    const context = await this.beforePageDelete(pageId, appVersionId);

    const result = await dbTransactionWrap(async (manager: EntityManager) => {
      // Scoped to the version being edited; a missing (or foreign) page id is a controlled
      // 404 — a replayed delete must not surface as HTTP 500 (MCP report 2026-10-15, N1).
      const pageExists = await manager.findOne(Page, {
        where: { id: pageId, appVersionId },
      });

      if (!pageExists) {
        throw new NotFoundException('Page not found');
      }

      await this.appValidationService.check('pages', [{ op: 'delete', id: pageId, data: { deleteAssociatedPages } }], {
        appVersionId,
        organizationId,
        manager,
      });

      if (editingVersion?.homePageId === pageId) {
        throw new Error('Cannot delete home page');
      }
      if (pageExists.isPageGroup) {
        // Capture child page IDs before group deletion for history tracking
        if (deleteAssociatedPages && context) {
          const childPages = await manager.find(Page, {
            where: { appVersionId, pageGroupId: pageId },
            select: ['id'],
          });
          context.childPageIds = childPages.map((p) => p.id);
        }

        return await this.pageHelperService.deletePageGroup(
          pageExists,
          appVersionId,
          deleteAssociatedPages,
          organizationId
        );
      }
      this.eventHandlerService.cascadeDeleteEvents(pageExists.id);
      const pageDeleted = await manager.delete(Page, pageId);

      if (pageDeleted.affected === 0) {
        throw new Error('Page not deleted');
      }

      return await this.pageHelperService.rearrangePagesOrderPostDeletion(pageExists, manager, organizationId);
    });

    const operationTimestamp = Date.now();
    this.afterPageDelete(context, pageId, appVersionId, historyUserId, operationTimestamp).catch((err) =>
      console.error('[AppHistory] Fire-and-forget afterPageDelete failed:', err.message)
    );

    return result;
  }

  /**
   * Delete a page using an existing EntityManager (for use within transactions).
   * This method performs the core deletion logic without creating a new transaction.
   * @param pageId - The ID of the page to delete
   * @param manager - The EntityManager to use for the deletion
   * @param organizationId - The organization ID for license validation
   * @param options - Optional deletion options
   */
  async deletePageWithManager(
    pageId: string,
    manager: EntityManager,
    organizationId: string,
    options: DeletePageOptions = {}
  ): Promise<void> {
    const { skipReorder = false, deleteAssociatedPages = false } = options;

    const pageExists = await manager.findOne(Page, {
      where: { id: pageId },
    });

    if (!pageExists) {
      throw new NotFoundException('Page not found');
    }

    await this.appValidationService.check('pages', [{ op: 'delete', id: pageId, data: { deleteAssociatedPages } }], {
      appVersionId: pageExists.appVersionId,
      organizationId,
      manager,
    });

    // Handle page group deletion (EE feature - will be overridden in EE service)
    if (pageExists.isPageGroup) {
      await this.deletePageGroupWithManager(pageExists, manager, organizationId, {
        deleteAssociatedPages,
        skipReorder,
      });
      return;
    }

    // Cascade delete events for the page
    await this.cascadeDeleteEventsWithManager(pageExists.id, manager);

    // Delete the page
    const deleteResult = await manager.delete(Page, pageId);

    if (deleteResult.affected === 0) {
      throw new Error('Page not deleted');
    }

    // Rearrange page order after deletion (unless skipped for bulk operations)
    if (!skipReorder) {
      await this.pageHelperService.rearrangePagesOrderPostDeletion(pageExists, manager, organizationId);
    }
  }

  /**
   * Delete a page group with an existing EntityManager.
   * Base implementation throws error - EE service will override this.
   */
  protected async deletePageGroupWithManager(
    page: Page,
    manager: EntityManager,
    organizationId: string,
    options: { deleteAssociatedPages?: boolean; skipReorder?: boolean }
  ): Promise<void> {
    throw new Error('Page groups are an enterprise feature');
  }

  /**
   * Cascade delete events for a source ID using an existing EntityManager.
   */
  protected async cascadeDeleteEventsWithManager(sourceId: string, manager: EntityManager): Promise<void> {
    const allEvents = await manager.find(EventHandler, {
      where: { sourceId },
    });
    await manager.remove(allEvents);
  }

  async findModuleContainer(appVersionId: string, organizationId: string): Promise<any> {
    return this.pageHelperService.findModuleContainer(appVersionId, organizationId);
  }

  async findModuleContainersForVersions(
    appVersionIds: string[],
    _organizationId: string,
    manager: EntityManager
  ): Promise<Map<string, any>> {
    const versionIds = appVersionIds.filter(Boolean);
    if (versionIds.length === 0) return new Map();

    const pagesByVersion = await this.pageHelperService.findFirstPagesByVersionIds(versionIds, manager);
    if (pagesByVersion.size === 0) return new Map();

    const pageIds = [...pagesByVersion.values()].map((p) => p.id);
    const componentsByPage = await this.componentsService.getAllComponentsForPages(pageIds, manager);

    const moduleContainerByVersion = new Map<string, any>();
    for (const [versionId, page] of pagesByVersion) {
      const components = componentsByPage.get(page.id) ?? {};
      const moduleContainer = _.find(
        Object.values(components),
        (c: any) => c?.component?.component === 'ModuleContainer'
      );
      if (moduleContainer) moduleContainerByVersion.set(versionId, moduleContainer);
    }
    return moduleContainerByVersion;
  }
}
