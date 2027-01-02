import { lockCarriedLibraryPins } from '@modules/query-library/locking';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { AppEnvironment } from '@entities/app_environments.entity';
import { AppVersion } from '@entities/app_version.entity';
import { DataQuery } from '@entities/data_query.entity';
import { DataSource } from '@entities/data_source.entity';
import { DataSourceVersion } from '@entities/data_source_version.entity';
import { DataSourceVersionOptions } from '@entities/data_source_version_options.entity';
import { EventHandler, Target } from '@entities/event_handler.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import { EntityManager } from 'typeorm';
import { Credential } from 'src/entities/credential.entity';
import * as uuid from 'uuid';
import { Page } from '@entities/page.entity';
import { Component } from '@entities/component.entity';
import { Layout } from '@entities/layout.entity';
import { deduplicateLayoutsByType } from 'src/helpers/layout.helper';
import { assignMissingComponentCoRelationIds } from 'src/helpers/co_relation_id.helper';
import { isEmpty, set } from 'lodash';
import { updateEntityReferences } from 'src/helpers/import_export.helpers';
import { AppResourceMappings } from '@modules/apps/types';
import { LayoutDimensionUnits } from '@modules/apps/constants';
import { DataSourcesUtilService } from '@modules/data-sources/util.service';
import { DataSourceScopes } from '@modules/data-sources/constants';
import { DataSourcesRepository } from '@modules/data-sources/repository';
import { DataQueryRepository } from '@modules/data-queries/repository';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { WorkflowBundle } from '@entities/workflow_bundle.entity';
import { App } from '@entities/app.entity';
import { APP_TYPES } from '@modules/apps/constants';
import { IVersionsCreateService } from '../interfaces/services/ICreateService';
import { DatasourceUserTokenData } from '@entities/data_source_user_token.entity';
import { EncryptionService } from '@modules/encryption/service';
import { CodeModeSourceService } from '@modules/code-mode-source/service';
import {
  parseParentIdAndSuffix,
  SLOTTED_PARENT_TYPES,
  remapFlexContainerChildOrder,
  remapParentIdForVersionCopy,
  shouldSkipComponentOnVersionCopy,
} from '../helpers/version-copy-parent.helper';

@Injectable()
export class VersionsCreateService implements IVersionsCreateService {
  // Property injection, so the edition subclass keeps its constructor.
  @Optional() @Inject(CodeModeSourceService) protected readonly codeModeSourceService?: CodeModeSourceService;

  constructor(
    protected readonly appEnvironmentUtilService: AppEnvironmentUtilService,
    protected readonly dataSourceUtilService: DataSourcesUtilService,
    protected readonly dataSourceRepository: DataSourcesRepository,
    protected readonly dataQueryRepository: DataQueryRepository,
    protected readonly encryptionService: EncryptionService
  ) {}
  async setupNewVersion(
    appVersion: AppVersion,
    versionFrom: AppVersion,
    organizationId: string,
    manager: EntityManager
  ): Promise<void> {
    await dbTransactionWrap(async (manager: EntityManager) => {
      appVersion.showViewerNavigation = versionFrom.showViewerNavigation;
      appVersion.globalSettings = versionFrom.globalSettings;
      appVersion.pageSettings = versionFrom.pageSettings;
      await manager.save(appVersion);

      const oldDataQueryToNewMapping = await this.createNewDataSourcesAndQueriesForVersion(
        appVersion,
        versionFrom,
        organizationId,
        manager
      );

      const { oldComponentToNewComponentMapping, oldPageToNewPageMapping } =
        await this.createNewPagesAndComponentsForVersion(
          manager,
          appVersion,
          versionFrom.id,
          versionFrom.homePageId,
          oldDataQueryToNewMapping
        );

      await this.updateEntityReferencesForNewVersion(manager, {
        componentsMapping: oldComponentToNewComponentMapping,
        dataQueryMapping: oldDataQueryToNewMapping,
      });

      if (appVersion.globalSettings) {
        const globalSettings = appVersion.globalSettings;
        const updatedGlobalSettings = updateEntityReferences(globalSettings, {
          ...oldDataQueryToNewMapping,
          ...oldComponentToNewComponentMapping,
        });
        await manager.update(AppVersion, { id: appVersion.id }, { globalSettings: updatedGlobalSettings });
      }

      // All pages' component ids must exist before rewriting cross-page variable references.
      const copiedPages = await manager.find(Page, {
        where: { appVersionId: appVersion.id },
        select: ['id', 'variables'],
      });
      const variableReferenceMapping = { ...oldDataQueryToNewMapping, ...oldComponentToNewComponentMapping };
      for (const page of copiedPages) {
        if (page.variables && Object.keys(page.variables).length > 0) {
          await manager.update(
            Page,
            { id: page.id },
            {
              variables: updateEntityReferences(page.variables, variableReferenceMapping),
            }
          );
        }
      }

      await this.updateEventActionsForNewVersionWithNewMappingIds(
        manager,
        appVersion.id,
        oldDataQueryToNewMapping,
        oldComponentToNewComponentMapping,
        oldPageToNewPageMapping
      );

      const app = await manager.findOne(App, { where: { id: appVersion.appId } });
      if (app?.type === APP_TYPES.WORKFLOW) {
        await this.copyWorkflowBundlesForVersion(manager, appVersion.id, versionFrom.id);
      }
      await this.codeModeSourceService?.afterVersionCopied(
        manager,
        versionFrom.id,
        appVersion.id,
        oldPageToNewPageMapping ?? {}
      );
    }, manager);
  }

  protected async createNewDataSourcesAndQueriesForVersion(
    appVersion: AppVersion,
    versionFrom: AppVersion,
    organizationId: string,
    manager: EntityManager
  ) {
    const oldDataQueryToNewMapping = {};

    const appEnvironments: AppEnvironment[] = await this.appEnvironmentUtilService.getAll(
      organizationId,
      null,
      manager
    );

    const globalQueries: DataQuery[] = await this.dataQueryRepository.getQueriesByVersionId(
      versionFrom.id,
      DataSourceScopes.GLOBAL,
      manager
    );
    const dataSources = versionFrom?.dataSources.filter((ds) => ds.scope == DataSourceScopes.LOCAL); //Local data sources
    const globalDataSources = [...new Map(globalQueries.map((gq) => [gq.dataSource.id, gq.dataSource])).values()];
    await lockCarriedLibraryPins(manager, organizationId, [
      ...globalQueries,
      ...(dataSources ?? []).flatMap((source) =>
        (source.dataQueries ?? []).map((query) => ({ ...query, kind: source.kind }))
      ),
    ]);

    const dataSourceMapping = {};
    const newDataQueries = [];
    const allEvents = await manager.find(EventHandler, {
      where: { appVersionId: versionFrom?.id, target: Target.dataQuery },
    });

    if (dataSources?.length > 0 || globalDataSources?.length > 0) {
      if (dataSources?.length > 0) {
        for (const dataSource of dataSources) {
          const dataSourceParams: Partial<DataSource> = {
            // The copy's default DSV takes this name, and (name, branch_id) is unique per workspace.
            name: await this.dataSourceUtilService.generateUniqueName(dataSource.name, organizationId, manager),
            kind: dataSource.kind,
            type: dataSource.type,
            co_relation_id: dataSource?.co_relation_id,
            appVersionId: appVersion.id,
            organizationId,
          };
          const newDataSource = await manager.save(manager.create(DataSource, dataSourceParams));
          dataSourceMapping[dataSource.id] = newDataSource.id;

          const dataQueries = versionFrom?.dataSources?.find((ds) => ds.id === dataSource.id).dataQueries;

          for (const dataQuery of dataQueries) {
            const dataQueryParams = {
              name: dataQuery.name,
              options: dataQuery.options,
              dataSourceId: newDataSource.id,
              appVersionId: appVersion.id,
              co_relation_id: dataQuery?.co_relation_id,
            };
            const newQuery = await manager.save(manager.create(DataQuery, dataQueryParams));

            const dataQueryEvents = allEvents.filter((event) => event.sourceId === dataQuery.id);

            dataQueryEvents.forEach(async (event, index) => {
              const newEvent = new EventHandler();

              newEvent.id = uuid.v4();
              newEvent.name = event.name;
              newEvent.sourceId = newQuery.id;
              newEvent.target = event.target;
              newEvent.event = event.event;
              newEvent.index = event.index ?? index;
              newEvent.appVersionId = appVersion.id;
              newEvent.co_relation_id = event?.co_relation_id;

              await manager.save(newEvent);
            });

            oldDataQueryToNewMapping[dataQuery.id] = newQuery.id;
            newDataQueries.push(newQuery);
          }
        }
      }

      if (globalQueries?.length > 0) {
        for (const globalQuery of globalQueries) {
          const dataQueryParams = {
            name: globalQuery.name,
            options: globalQuery.options,
            dataSourceId: globalQuery.dataSourceId,
            appVersionId: appVersion.id,
            co_relation_id: globalQuery?.co_relation_id,
          };

          const newQuery = await manager.save(manager.create(DataQuery, dataQueryParams));
          const dataQueryEvents = allEvents.filter((event) => event.sourceId === globalQuery.id);

          dataQueryEvents.forEach(async (event, index) => {
            const newEvent = new EventHandler();

            newEvent.id = uuid.v4();
            newEvent.name = event.name;
            newEvent.sourceId = newQuery.id;
            newEvent.target = event.target;
            newEvent.event = event.event;
            newEvent.index = event.index ?? index;
            newEvent.appVersionId = appVersion.id;
            newEvent.co_relation_id = event?.co_relation_id;

            await manager.save(newEvent);
          });
          oldDataQueryToNewMapping[globalQuery.id] = newQuery.id;
          newDataQueries.push(newQuery);
        }
      }

      for (const newQuery of newDataQueries) {
        const newOptions = this.replaceDataQueryOptionsWithNewDataQueryIds(newQuery.options, oldDataQueryToNewMapping);
        newQuery.options = newOptions;

        await manager.save(newQuery);
      }

      appVersion.definition = this.replaceDataQueryIdWithinDefinitions(appVersion.definition, oldDataQueryToNewMapping);
      await manager.save(appVersion);

      for (const appEnvironment of appEnvironments) {
        for (const dataSource of dataSources) {
          // Read source options from the default-branch DataSourceVersion
          const sourceDsv = await DataSourcesRepository.findDefaultDsvForDataSource(manager, dataSource.id);
          const sourceDsvo = sourceDsv
            ? await manager.findOne(DataSourceVersionOptions, {
                where: { dataSourceVersionId: sourceDsv.id, environmentId: appEnvironment.id },
              })
            : null;
          const sourceOptions = sourceDsvo?.options || {};

          const convertedOptions = this.convertToArrayOfKeyValuePairs(sourceOptions);
          const newOptions = await this.dataSourceUtilService.parseOptionsForCreate(convertedOptions, false, manager);
          await this.setNewCredentialValueFromOldValue(newOptions, convertedOptions, manager);

          // Create default DSV + DSVO for the new version's data source
          const newDsId = dataSourceMapping[dataSource.id];
          let defaultDsv = await DataSourcesRepository.findDefaultDsvForDataSource(manager, newDsId);
          if (!defaultDsv) {
            const ds = await manager.findOne(DataSource, { where: { id: newDsId }, select: ['id', 'name'] });
            const defaultBranchId = await DataSourcesRepository.resolveDefaultBranchIdForDataSource(manager, newDsId);
            defaultDsv = await manager.save(
              manager.create(DataSourceVersion, {
                dataSourceId: newDsId,
                name: ds?.name || 'v1',
                isActive: true,
                branchId: defaultBranchId,
              })
            );
          }
          const existingDsvo = await manager.findOne(DataSourceVersionOptions, {
            where: { dataSourceVersionId: defaultDsv.id, environmentId: appEnvironment.id },
          });
          if (!existingDsvo) {
            const newDsvo = await manager.save(
              manager.create(DataSourceVersionOptions, {
                dataSourceVersionId: defaultDsv.id,
                environmentId: appEnvironment.id,
                options: newOptions,
              })
            );
            // Copy token data from source DSVO to new DSVO
            if (sourceDsvo) {
              await this.duplicateTokenData(sourceDsvo.id, newDsvo.id, manager);
            }
          }
        }
      }

      // Removed: version-specific DSVs (app_version_id) are no longer created.
      // Released versions now read from the main-branch default DSV (is_default = true).
      // for (const globalDs of globalDataSources) {
      //   const dsvName = globalDs.name || 'v1';
      //   const existingDsv = await manager.findOne(DataSourceVersion, {
      //     where: { dataSourceId: globalDs.id, name: dsvName, branchId: null, isActive: true, isDefault: false },
      //   });
      //   if (existingDsv) { continue; }
      //   let sourceDsv = await manager.findOne(DataSourceVersion, {
      //     where: { dataSourceId: globalDs.id, appVersionId: versionFrom.id },
      //   });
      //   if (!sourceDsv) {
      //     sourceDsv = await manager.findOne(DataSourceVersion, { where: { dataSourceId: globalDs.id, isDefault: true } });
      //   }
      //   const newDsv = await manager.save(manager.create(DataSourceVersion, {
      //     dataSourceId: globalDs.id, name: dsvName, isDefault: false, isActive: true,
      //     appVersionId: appVersion.id, branchId: null, versionFromId: sourceDsv?.id || null,
      //   }));
      //   ... copy DsvOptions ...
      // }
    }

    return oldDataQueryToNewMapping;
  }

  protected replaceDataQueryOptionsWithNewDataQueryIds(options, dataQueryMapping) {
    if (options && options.events) {
      const replacedEvents = options.events.map((event) => {
        if (event.queryId) {
          event.queryId = dataQueryMapping[event.queryId];
        }
        return event;
      });
      options.events = replacedEvents;
    }
    return options;
  }

  protected replaceDataQueryIdWithinDefinitions(definition, dataQueryMapping) {
    if (definition?.pages) {
      for (const pageId of Object.keys(definition?.pages)) {
        if (definition.pages[pageId].events) {
          const replacedPageEvents = definition.pages[pageId].events.map((event) => {
            if (event.queryId) {
              event.queryId = dataQueryMapping[event.queryId];
            }
            return event;
          });
          definition.pages[pageId].events = replacedPageEvents;
        }
        if (definition.pages[pageId].components) {
          for (const id of Object.keys(definition.pages[pageId].components)) {
            const component = definition.pages[pageId].components[id].component;

            if (component?.definition?.events) {
              const replacedComponentEvents = component.definition.events.map((event) => {
                if (event.queryId) {
                  event.queryId = dataQueryMapping[event.queryId];
                }
                return event;
              });
              component.definition.events = replacedComponentEvents;
            }

            if (component?.definition?.properties?.actions?.value) {
              for (const value of component.definition.properties.actions.value) {
                if (value?.events) {
                  const replacedComponentActionEvents = value.events.map((event) => {
                    if (event.queryId) {
                      event.queryId = dataQueryMapping[event.queryId];
                    }
                    return event;
                  });
                  value.events = replacedComponentActionEvents;
                }
              }
            }

            if (component?.component === 'Table') {
              for (const column of component?.definition?.properties?.columns?.value ?? []) {
                if (column?.events) {
                  const replacedComponentActionEvents = column.events.map((event) => {
                    if (event.queryId) {
                      event.queryId = dataQueryMapping[event.queryId];
                    }
                    return event;
                  });
                  column.events = replacedComponentActionEvents;
                }
              }
            }

            definition.pages[pageId].components[id].component = component;
          }
        }
      }
    }

    // Handle workflow definitions - remap DataQuery IDs in definition.queries
    if (definition?.queries && Array.isArray(definition.queries)) {
      definition.queries = definition.queries.map((query) => {
        if (query.id && dataQueryMapping[query.id]) {
          return {
            ...query,
            id: dataQueryMapping[query.id],
          };
        }
        return query;
      });
    }

    return definition;
  }

  protected convertToArrayOfKeyValuePairs(options): Array<object> {
    if (!options) return;
    return Object.keys(options).map((key) => {
      return {
        key: key,
        value: options[key]['value'],
        encrypted: options[key]['encrypted'],
        credential_id: options[key]['credential_id'],
      };
    });
  }

  protected async setNewCredentialValueFromOldValue(newOptions: any, oldOptions: any, manager: EntityManager) {
    const newOptionsWithCredentials = this.convertToArrayOfKeyValuePairs(newOptions).filter((opt) => opt['encrypted']);

    for (const newOption of newOptionsWithCredentials) {
      const oldOption = oldOptions.find((oldOption) => oldOption['key'] == newOption['key']);
      const oldCredential = await manager.findOne(Credential, {
        where: { id: oldOption.credential_id },
      });
      const newCredential = await manager.findOne(Credential, {
        where: { id: newOption['credential_id'] },
      });
      newCredential.valueCiphertext = oldCredential.valueCiphertext;

      await manager.save(newCredential);
    }
  }

  protected async createNewPagesAndComponentsForVersion(
    manager: EntityManager,
    appVersion: AppVersion,
    versionFromId: string,
    prevHomePagePage: string,
    oldDataQueryToNewMapping: Record<string, unknown>
  ) {
    const pages = await manager
      .createQueryBuilder(Page, 'page')
      .leftJoinAndSelect('page.components', 'component')
      .leftJoinAndSelect('component.layouts', 'layout')
      .where('page.appVersionId = :appVersionId', { appVersionId: versionFromId })
      .getMany();

    const allEvents = await manager.find(EventHandler, {
      where: { appVersionId: versionFromId },
    });

    let homePageId = prevHomePagePage;

    const newComponents = [];
    const newComponentLayouts = [];
    const oldComponentToNewComponentMapping = {};
    const oldPageToNewPageMapping = {};

    const isChildOfTabsOrCalendar = (component, allComponents = [], componentParentId = undefined) => {
      if (componentParentId) {
        const { baseId } = parseParentIdAndSuffix(componentParentId);
        if (!baseId) return false;

        const parentComponent = allComponents.find((comp) => comp.id === baseId);

        if (parentComponent) {
          return SLOTTED_PARENT_TYPES.includes(parentComponent.type);
        }
      }
      return false;
    };

    const isChildOfKanbanModal = (componentParentId: string, allComponents = []) => {
      if (!componentParentId || !componentParentId.includes('modal')) return false;

      if (componentParentId) {
        const { baseId } = parseParentIdAndSuffix(componentParentId);
        if (!baseId) return false;

        const isParentKandban = allComponents.find((comp) => comp.id === baseId)?.type === 'Kanban';
        return isParentKandban;
      }
      return false;
    };

    const isChildOfHeaderOrFooter = (componentParentId: string) => {
      if (!componentParentId) return false;
      return componentParentId.endsWith('-header') || componentParentId.endsWith('-footer');
    };

    for (const page of pages) {
      const savedPage = await manager.save(
        manager.create(Page, {
          name: page.name,
          handle: page.handle,
          index: page.index,
          disabled: page.disabled,
          hidden: page.hidden,
          pageHeader: page.pageHeader,
          pageFooter: page.pageFooter,
          variables: page.variables,
          icon: page.icon,
          type: page.type,
          openIn: page.openIn,
          appId: page.appId,
          targetCorelationId: page.targetCorelationId,
          groupByFolder: page.groupByFolder,
          url: page.url,
          pageGroupId: page.pageGroupId,
          pageGroupIndex: page.pageGroupIndex,
          isPageGroup: page.isPageGroup,
          autoComputeLayout: page.autoComputeLayout,
          appVersionId: appVersion.id,
          co_relation_id: page.co_relation_id,
        })
      );
      oldPageToNewPageMapping[page.id] = savedPage.id;
      if (page.id === prevHomePagePage) {
        homePageId = savedPage.id;
      }

      const pageEvents = allEvents.filter((event) => event.sourceId === page.id);

      pageEvents.forEach(async (event, index) => {
        const newEvent = new EventHandler();

        newEvent.id = uuid.v4();
        newEvent.name = event.name;
        newEvent.sourceId = savedPage.id;
        newEvent.target = event.target;
        newEvent.event = event.event;
        newEvent.index = event.index ?? index;
        newEvent.appVersionId = appVersion.id;
        newEvent.co_relation_id = event?.co_relation_id;

        await manager.save(newEvent);
      });

      const originalPageComponents = page.components.filter(
        (component) => !shouldSkipComponentOnVersionCopy(component)
      );
      const validComponentIds = new Set(page.components.map((component) => component.id));

      await assignMissingComponentCoRelationIds(originalPageComponents, manager);

      const tempNewComponents: Component[] = [];
      for (const component of originalPageComponents) {
        const newComponent = new Component();
        newComponent.id = uuid.v4();
        newComponent.co_relation_id = component?.co_relation_id;
        oldComponentToNewComponentMapping[component.id] = newComponent.id;
        tempNewComponents.push(newComponent);
      }

      for (const originalComponent of originalPageComponents) {
        const newComponent = tempNewComponents.find(
          (c) => c.id === oldComponentToNewComponentMapping[originalComponent.id]
        );

        if (!newComponent) {
          console.error(`ERROR: New component instance not found for original ID ${originalComponent.id}.`);
          continue;
        }

        Object.assign(newComponent, {
          name: originalComponent.name,
          type: originalComponent.type,
          pageId: savedPage.id,
          properties: originalComponent.properties,
          styles: originalComponent.styles,
          validation: originalComponent.validation,
          general: originalComponent.general,
          generalStyles: originalComponent.generalStyles,
          displayPreferences: originalComponent.displayPreferences,
          page: savedPage,
        });

        let parentId = originalComponent.parent ? originalComponent.parent : null;

        if (newComponent?.properties?.buttonToSubmit?.value) {
          const oldButtonId = newComponent.properties.buttonToSubmit.value;
          if (oldButtonId && oldComponentToNewComponentMapping[oldButtonId]) {
            set(newComponent, 'properties.buttonToSubmit.value', oldComponentToNewComponentMapping[oldButtonId]);
          }
        }

        if (parentId) {
          // Preserve virtual container parents (canvas-header, canvas-footer) as-is
          // These are not UUID-based and should not be remapped
          if (parentId !== 'canvas-header' && parentId !== 'canvas-footer') {
            const isParentTabOrCalendarFlag = isChildOfTabsOrCalendar(
              originalComponent,
              originalPageComponents,
              parentId
            );
            const isParentHeaderOrFooterFlag = isChildOfHeaderOrFooter(parentId);
            const isKanbanModalChildFlag = isChildOfKanbanModal(parentId, originalPageComponents);

            if (isParentTabOrCalendarFlag || isParentHeaderOrFooterFlag) {
              const { suffix } = parseParentIdAndSuffix(parentId);
              parentId = remapParentIdForVersionCopy(
                parentId,
                oldComponentToNewComponentMapping,
                validComponentIds,
                suffix
              );
            } else if (isKanbanModalChildFlag) {
              parentId = remapParentIdForVersionCopy(
                parentId,
                oldComponentToNewComponentMapping,
                validComponentIds,
                'modal'
              );
            } else {
              parentId = remapParentIdForVersionCopy(parentId, oldComponentToNewComponentMapping, validComponentIds);
            }
          }
        }

        newComponent.parent = parentId;

        // Deduplicate layouts by type to prevent duplicate layout rows from propagating
        const uniqueLayouts = deduplicateLayoutsByType(originalComponent.layouts);
        uniqueLayouts.forEach((layout) => {
          const newLayout = new Layout();
          newLayout.id = uuid.v4();
          newLayout.co_relation_id = layout?.co_relation_id;
          newLayout.type = layout.type;
          newLayout.top = layout.top;
          newLayout.left = layout.left;
          newLayout.width = layout.width;
          newLayout.height = layout.height;
          if (layout.widthPx != null) newLayout.widthPx = layout.widthPx;
          if (layout.fillWidth != null) newLayout.fillWidth = layout.fillWidth;
          if (layout.grow != null) newLayout.grow = layout.grow;
          if (layout.minWidthPx != null) newLayout.minWidthPx = layout.minWidthPx;
          newLayout.componentId = newComponent.id;
          newLayout.dimensionUnit = LayoutDimensionUnits.COUNT;

          newLayout.component = newComponent;

          newComponentLayouts.push(newLayout);
        });

        const componentEvents = allEvents.filter((event) => event.sourceId === originalComponent.id);
        componentEvents.forEach(async (event, index) => {
          const newEvent = new EventHandler();
          newEvent.id = uuid.v4();
          newEvent.co_relation_id = event?.co_relation_id;
          newEvent.name = event.name;
          newEvent.sourceId = newComponent.id;
          newEvent.target = event.target;
          newEvent.event = event.event;
          newEvent.index = event.index ?? index;
          newEvent.appVersionId = appVersion.id;

          await manager.save(newEvent);
        });

        newComponents.push(newComponent);
      }

      await manager.save(newComponents);
      await manager.save(newComponentLayouts);
    }

    await manager.update(AppVersion, { id: appVersion.id }, { homePageId });

    return { oldComponentToNewComponentMapping, oldPageToNewPageMapping };
  }

  protected async updateEntityReferencesForNewVersion(manager: EntityManager, resourceMapping: AppResourceMappings) {
    const mappings = { ...resourceMapping.componentsMapping, ...resourceMapping.dataQueryMapping };
    const newComponentIds = Object.values(resourceMapping.componentsMapping);
    const newQueriesIds = Object.values(resourceMapping.dataQueryMapping);

    if (newComponentIds.length > 0) {
      const components = await manager
        .createQueryBuilder(Component, 'components')
        .where('components.id IN(:...componentIds)', { componentIds: newComponentIds })
        .select([
          'components.id',
          'components.properties',
          'components.styles',
          'components.general',
          'components.validation',
          'components.generalStyles',
          'components.displayPreferences',
        ])
        .getMany();

      const toUpdateComponents = components.filter((component) => {
        // FlexContainer childOrder holds raw child ids (not a {{...}} binding), so it must be
        // remapped explicitly to the new component ids — otherwise the saved flex-child order
        // is lost on draft/version creation (issue #5153).
        remapFlexContainerChildOrder(component, resourceMapping.componentsMapping);
        return updateEntityReferences(component, mappings);
      });

      if (!isEmpty(toUpdateComponents)) {
        await manager.save(toUpdateComponents);
      }
    }

    if (newQueriesIds.length > 0) {
      const dataQueries = await manager
        .createQueryBuilder(DataQuery, 'dataQueries')
        .where('dataQueries.id IN(:...dataQueryIds)', { dataQueryIds: newQueriesIds })
        .select(['dataQueries.id', 'dataQueries.options'])
        .getMany();

      const toUpdateDataQueries = dataQueries.filter((dataQuery) => {
        return updateEntityReferences(dataQuery, mappings);
      });

      if (!isEmpty(toUpdateDataQueries)) {
        await manager.save(toUpdateDataQueries);
      }
    }
  }

  protected async updateEventActionsForNewVersionWithNewMappingIds(
    manager: EntityManager,
    versionId: string,
    oldDataQueryToNewMapping: Record<string, unknown>,
    oldComponentToNewComponentMapping: Record<string, unknown>,
    oldPageToNewPageMapping: Record<string, unknown>
  ) {
    const allEvents = await manager.find(EventHandler, {
      where: { appVersionId: versionId },
    });

    const mappings = { ...oldDataQueryToNewMapping, ...oldComponentToNewComponentMapping } as Record<string, string>;

    for (const event of allEvents) {
      const eventDefinition = updateEntityReferences(event.event, mappings);

      if (
        eventDefinition?.actionId === 'run-query' ||
        eventDefinition?.actionId === 'refresh-query-cache' ||
        eventDefinition?.actionId === 'reset-query' ||
        eventDefinition?.actionId === 'abort-query'
      ) {
        eventDefinition.queryId = oldDataQueryToNewMapping[eventDefinition.queryId];
      }

      if (eventDefinition?.actionId === 'control-component') {
        eventDefinition.componentId = oldComponentToNewComponentMapping[eventDefinition.componentId];
      }

      if (eventDefinition?.actionId === 'scroll-component-into-view') {
        eventDefinition.componentId = oldComponentToNewComponentMapping[eventDefinition.componentId];
      }

      if (eventDefinition?.actionId === 'switch-page') {
        eventDefinition.pageId = oldPageToNewPageMapping[eventDefinition.pageId];
      }

      if (eventDefinition?.actionId == 'show-modal' || eventDefinition?.actionId === 'close-modal') {
        eventDefinition.modal = oldComponentToNewComponentMapping[eventDefinition.modal];
      }

      if (eventDefinition?.actionId === 'set-table-page') {
        eventDefinition.table = oldComponentToNewComponentMapping[eventDefinition.table];
      }
      event.event = eventDefinition;
      await manager.save(event);
    }
  }

  protected async copyWorkflowBundlesForVersion(
    manager: EntityManager,
    newAppVersionId: string,
    sourceAppVersionId: string
  ): Promise<void> {
    const sourceBundles = await manager.find(WorkflowBundle, {
      where: { appVersionId: sourceAppVersionId },
    });

    for (const bundle of sourceBundles) {
      await manager.save(
        manager.create(WorkflowBundle, {
          appVersionId: newAppVersionId,
          language: bundle.language,
          runtimeVersion: bundle.runtimeVersion,
          dependencies: bundle.dependencies,
          bundleBinary: bundle.bundleBinary,
          bundleSize: bundle.bundleSize,
          bundleSha: bundle.bundleSha,
          status: bundle.status,
          generationTimeMs: bundle.generationTimeMs,
          error: bundle.error,
        })
      );
    }
  }

  protected async duplicateTokenData(
    sourceDsvoId: string,
    targetDsvoId: string,
    manager: EntityManager
  ): Promise<void> {
    const tokenRows = await manager.find(DatasourceUserTokenData, {
      where: { dataSourceVersionOptionId: sourceDsvoId },
    });

    for (const row of tokenRows) {
      const accessToken = row.authToken
        ? await this.encryptionService.decryptColumnValue('credentials', 'value', row.authToken)
        : null;
      const refreshToken = row.refreshToken
        ? await this.encryptionService.decryptColumnValue('credentials', 'value', row.refreshToken)
        : null;

      await this.dataSourceUtilService.upsertUserTokenData(
        targetDsvoId,
        row.userId ?? null,
        accessToken,
        refreshToken,
        manager,
        row.moreDetails ?? null
      );
    }
  }
}
