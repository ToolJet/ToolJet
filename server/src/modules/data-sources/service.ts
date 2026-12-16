import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DataSourcesRepository } from './repository';
import { DataSourcesUtilService } from './util.service';
import { DataQueriesUtilService } from '@modules/data-queries/util.service';
import { User } from '@entities/user.entity';
import { decode } from 'js-base64';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { decamelizeKeys } from 'humps';
import { DataSourceScopes, DataSourceTypes } from './constants';
import {
  AuthorizeDataSourceOauthDto,
  CreateDataSourceDto,
  GetDataSourceOauthUrlDto,
  TestDataSourceDto,
  TestSampleDataSourceDto,
  UpdateDataSourceDto,
} from './dto';
import { GetQueryVariables, UpdateOptions } from './types';
import { DataSource } from '@entities/data_source.entity';
import { PluginsServiceSelector } from './services/plugin-selector.service';
import { IDataSourcesService } from './interfaces/IService';
import { FolderDataSourcesUtilService } from '@modules/folder-data-sources/util.service';
import { LIBRARY_KIND } from '@modules/data-queries/library/library-query.util';
import { RequestContext } from '@modules/request-context/service';
import { AUDIT_LOGS_REQUEST_CONTEXT_KEY } from '@modules/app/constants';
import * as fs from 'fs';
import { UserPermissions } from '@modules/ability/types';
import { QueryResult } from '@tooljet/plugins/dist/packages/common/lib';
import { DataSourceVersion } from '@entities/data_source_version.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import { EntityManager } from 'typeorm';
import { cloneDeep } from 'lodash';
import { Organization } from '@entities/organization.entity';
import { viewableDataSourceIdsV2 } from './ability/v2-visibility';
import {
  DataSourceV2ResponseDto,
  GetDataSourceV2QueryDto,
  ListDataSourceQueriesV2QueryDto,
  ListDataSourceQueriesV2ResponseDto,
  ListDataSourcesV2QueryDto,
  ListDataSourcesV2ResponseDto,
  TestDataSourceConnectionV2Dto,
  TestDataSourceConnectionV2ResponseDto,
  toDataSourceQueryV2Response,
  toDataSourceV2Response,
  toTestDataSourceConnectionV2Response,
} from './dto/v2';
import { PaginationV2ResponseDto } from '@modules/external-apis/dto';

const CONNECTION_TEST_TIMEOUT_MS = 30_000;
const CONNECTION_TEST_MESSAGE_LIMIT = 500;
const TOKEN_OPTION_KEYS = ['access_token', 'refresh_token'];

type StoredOption = { value?: unknown; encrypted?: boolean };

// Plugin errors can echo what they were given: strip decrypted secrets, resolved constants and tokens.
export function redactConnectionTestMessage(
  message: string,
  storedOptions: Record<string, StoredOption>,
  resolvedOptions: Record<string, unknown>
): string {
  const sensitiveKeys = [
    ...Object.entries(storedOptions)
      .filter(([, option]) => option?.encrypted || (typeof option?.value === 'string' && option.value.includes('{{')))
      .map(([key]) => key),
    ...TOKEN_OPTION_KEYS,
  ];
  const secrets = sensitiveKeys
    .map((key) => resolvedOptions[key])
    .filter((value): value is string => typeof value === 'string' && value.length >= 4)
    .sort((a, b) => b.length - a.length);
  const redacted = secrets.reduce((text, secret) => text.split(secret).join('********'), message);
  return redacted.length > CONNECTION_TEST_MESSAGE_LIMIT
    ? `${redacted.slice(0, CONNECTION_TEST_MESSAGE_LIMIT)}…`
    : redacted;
}

const toPagination = (page: number, perPage: number, totalCount: number): PaginationV2ResponseDto =>
  Object.assign(new PaginationV2ResponseDto(), { page, perPage, totalCount });

@Injectable()
export class DataSourcesService implements IDataSourcesService {
  constructor(
    protected readonly dataSourcesRepository: DataSourcesRepository,
    protected readonly dataSourcesUtilService: DataSourcesUtilService,
    protected readonly dataQueriesUtilService: DataQueriesUtilService,
    protected readonly appEnvironmentsUtilService: AppEnvironmentUtilService,
    protected readonly pluginsServiceSelector: PluginsServiceSelector,
    protected readonly folderDataSourcesUtilService: FolderDataSourcesUtilService
  ) {}

  async getForApp(
    query: GetQueryVariables,
    user: User,
    userPermissions: UserPermissions
  ): Promise<{ data_sources: object[]; data_source_folders: object[] }> {
    const shouldIncludeWorkflows = query.shouldIncludeWorkflows ?? true;

    // Removed: appVersionId-based branchId derivation (app_version_id dropped from data_source_versions).
    // Released versions now use is_default DSV; branch editors pass branchId directly.
    // if (!query.branchId && query.appVersionId) { ... }

    let dataSources = await this.dataSourcesRepository.allGlobalDS(userPermissions, user.organizationId, query ?? {});

    if (!shouldIncludeWorkflows) {
      // remove workflowsdefault data source from static data sources
      dataSources = dataSources.filter((dataSource) => dataSource.kind !== 'workflows');
    }
    // Callers that don't pass the flag get main's list; only the controller opts the library source in.
    if (!query.shouldIncludeLibrary) dataSources = dataSources.filter((dataSource) => dataSource.kind !== LIBRARY_KIND);
    const decamelizedDatasources = decamelizeKeys(dataSources);

    // Group the (already permission-filtered) data sources by their data-source folder. Only ids
    // that survived the permission filter above are kept, and empty folders are dropped — so no
    // permission is resolved a second time here.
    const dataSourceFolders = await this.getDataSourceFoldersForApp(
      user.organizationId,
      query?.branchId,
      dataSources.map((dataSource) => dataSource.id)
    );

    return { data_sources: decamelizedDatasources, data_source_folders: dataSourceFolders };
  }

  // Assembles the `data_source_folders` payload for getForApp: each folder's metadata plus the ids
  // of the permitted data sources it contains. `permittedDataSourceIds` is the id list of the
  // already permission-filtered data sources, so this only intersects — it never re-resolves
  // permissions. Folder membership is branch-scoped; the effective branch mirrors the data-source
  // read (the passed branch, else the org's default branch).
  private async getDataSourceFoldersForApp(
    organizationId: string,
    branchId: string | undefined,
    permittedDataSourceIds: string[]
  ): Promise<object[]> {
    if (permittedDataSourceIds.length === 0) return [];

    return dbTransactionWrap(async (manager: EntityManager) => {
      const effectiveBranchId =
        branchId ?? (await DataSourcesRepository.resolveDefaultBranchId(manager, organizationId));
      if (!effectiveBranchId) return [];

      const folders = await this.folderDataSourcesUtilService.getFoldersWithDataSourceIds(
        organizationId,
        effectiveBranchId,
        permittedDataSourceIds,
        manager
      );

      return folders.map((folder) => ({
        id: folder.id,
        name: folder.name,
        type: folder.type,
        organization_id: folder.organizationId,
        created_at: folder.createdAt,
        updated_at: folder.updatedAt,
        data_sources: folder.dataSourceIds,
      }));
    });
  }

  async getAll(
    query: GetQueryVariables,
    user: User,
    userPermissions: UserPermissions
  ): Promise<{ data_sources: object[] }> {
    const selectedEnvironmentId =
      query.environmentId || (await this.appEnvironmentsUtilService.get(user.organizationId, null, true))?.id;

    const dataSources = await this.dataSourcesRepository.allGlobalDS(userPermissions, user.organizationId, {
      environmentId: selectedEnvironmentId,
      types: [DataSourceTypes.DEFAULT, DataSourceTypes.SAMPLE],
      branchId: query.branchId,
    });
    for (const dataSource of dataSources) {
      const parseIfNeeded = (data: any) => {
        if (typeof data === 'object' && data !== null) return data;
        if (Buffer.isBuffer(data) || typeof data === 'string') {
          return JSON.parse(decode(data.toString('utf8')));
        }
        return data;
      };
      try {
        if (dataSource.pluginId) {
          if (Buffer.isBuffer(dataSource.plugin.iconFile.data)) {
            dataSource.plugin.iconFile.data = dataSource.plugin.iconFile.data.toString('utf8');
          }
          dataSource.plugin.manifestFile.data = parseIfNeeded(dataSource.plugin.manifestFile.data);
          dataSource.plugin.operationsFile.data = parseIfNeeded(dataSource.plugin.operationsFile.data);
        }
      } catch (error) {
        throw new BadRequestException(
          `Error parsing plugin data for dataSourceId: ${dataSource.id}. Details: ${error.message}`
        );
      }
    }

    const decamelizedDatasources = dataSources.map((dataSource) => {
      if (dataSource.pluginId) {
        return dataSource;
      }

      if (dataSource.kind === 'openapi') {
        const { options, ...objExceptOptions } = dataSource;
        const tempDs = decamelizeKeys(objExceptOptions);
        const { spec, ...objExceptSpec } = options;
        const decamelizedOptions = decamelizeKeys(objExceptSpec);
        decamelizedOptions['spec'] = spec;
        tempDs['options'] = decamelizedOptions;
        return tempDs;
      }

      if (dataSource.type === DataSourceTypes.SAMPLE) {
        delete dataSource.options;
      }
      return decamelizeKeys(dataSource);
    });

    return { data_sources: decamelizedDatasources };
  }

  async create(createDataSourceDto: CreateDataSourceDto, user: User, branchId?: string): Promise<DataSource> {
    const { kind, name, options, plugin_id: pluginId, environment_id } = createDataSourceDto;

    if (kind === 'grpc') {
      const rootDir = process.cwd().split('/').slice(0, -1).join('/');
      const protoFilePath = `${rootDir}/protos/service.proto`;

      const filecontent = fs.readFileSync(protoFilePath, 'utf8');
      const rcps = await this.dataSourcesUtilService.getServiceAndRpcNames(filecontent);
      options.find((option) => option['key'] === 'protobuf').value = JSON.stringify(rcps, null, 2);
    }
    const dataSource = await this.dataSourcesUtilService.create(
      {
        name,
        kind,
        options,
        pluginId,
        environmentId: environment_id,
      },
      user,
      branchId
    );

    // Setting data for audit logs
    RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
      userId: user.id,
      organizationId: user.organizationId,
      resourceId: dataSource?.id,
      resourceName: dataSource?.name,
      resourceData: {
        dataSourceKind: dataSource?.kind,
        dataSourceScope: dataSource?.scope,
        appId: dataSource?.app?.id || null,
        appVersionId: dataSource?.appVersionId,
        environmentId: environment_id,
        pluginId: pluginId,
      },
      metadata: {
        createdAt: dataSource?.createdAt,
      },
    });

    return dataSource;
  }

  async update(updateDataSourceDto: UpdateDataSourceDto, user: User, updateOptions: UpdateOptions, branchId?: string) {
    const { name, options } = updateDataSourceDto;
    const { dataSourceId, environmentId } = updateOptions;

    // Fetch datasource details for audit log
    const dataSource = await this.dataSourcesRepository.findById(dataSourceId, user.organizationId);

    await this.dataSourcesUtilService.update(
      dataSourceId,
      user.organizationId,
      user.id,
      name,
      options,
      environmentId,
      branchId
    );

    // Setting data for audit logs
    RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
      userId: user.id,
      organizationId: user.organizationId,
      resourceId: dataSourceId,
      resourceName: name,
      resourceData: {
        dataSourceKind: dataSource?.kind,
        dataSourceScope: dataSource?.scope,
        appId: dataSource?.app?.id || null,
        appVersionId: dataSource?.appVersionId,
        environmentId: environmentId,
        updatedFields: Object.keys(updateDataSourceDto),
      },
      metadata: updateDataSourceDto,
    });
    return;
  }

  async validateOptions(
    dataSourceId: string,
    organizationId: string,
    environmentId: string,
    options: Record<string, any>,
    schema: Record<string, any>
  ) {
    return await this.dataSourcesUtilService.validateOptions(
      dataSourceId,
      organizationId,
      environmentId,
      options,
      schema
    );
  }

  async delete(dataSourceId: string, user: User, branchId?: string) {
    const dataSource = await this.dataSourcesRepository.findById(dataSourceId, user.organizationId);
    if (!dataSource) {
      return;
    }
    if (dataSource.type === DataSourceTypes.SAMPLE) {
      throw new BadRequestException('Cannot delete sample data source');
    }

    const result = await this.findQueriesLinkedToDatasource(dataSourceId, user.organizationId, branchId);
    if (result.dependent_queries) {
      throw new BadRequestException(`Datasource can't be deleted, queries are in use`);
    }

    // Branch-aware deletion. On a FEATURE branch the delete is branch-scoped and mergeable,
    // so it soft-deletes (is_active = false). On the DEFAULT branch the row is hard-deleted:
    // gitsync-off reads resolve the active default-branch row, so a lingering inactive row
    // serves no purpose — remove it outright. With no branch context the whole DS is deleted.
    const effectiveBranchId = dataSource.scope === DataSourceScopes.GLOBAL ? branchId || null : null;

    if (effectiveBranchId) {
      await dbTransactionWrap(async (manager: EntityManager) => {
        const defaultBranchId = await DataSourcesRepository.resolveDefaultBranchId(manager, user.organizationId);
        if (effectiveBranchId === defaultBranchId) {
          // Default branch: hard-delete the DSV row (no soft-delete).
          await manager.delete(DataSourceVersion, { dataSourceId, branchId: effectiveBranchId });
          // Clear both change tokens: lastSyncedCommit defeats the whole-pull skip,
          // dataSourcesGitTreeSha defeats the category-level skip. The row is gone
          // entirely (not just inactive), so the category skip's reconcile (an UPDATE)
          // has nothing to touch — only a full deserialize re-creates it.
          await manager.update(
            WorkspaceBranch,
            { id: effectiveBranchId },
            { lastSyncedCommit: null, dataSourcesGitTreeSha: null }
          );
        } else {
          // Feature branch: soft-delete so the deletion stays branch-scoped.
          await manager.update(
            DataSourceVersion,
            { dataSourceId, branchId: effectiveBranchId },
            { isActive: false, gitTreeSha: null, updatedAt: new Date() }
          );
          await manager.update(WorkspaceBranch, { id: effectiveBranchId }, { lastSyncedCommit: null });
        }

        // Drop this data source's folder mapping on the branch it was removed from. Both arms above
        // leave the data_sources row and the branch intact, so neither folder_data_sources FK
        // cascade fires — the mapping would otherwise linger and (on the default branch, where the
        // DSV is hard-deleted) survive a re-add. Scoped to effectiveBranchId; other branches keep
        // their mapping. Runs in the same transaction so the removal is atomic with the DSV change.
        await this.folderDataSourcesUtilService.removeDataSourceFromFolders(dataSourceId, effectiveBranchId, manager);
      });
    } else {
      // Whole data source deleted (no branch context) — the data_sources row goes, so every
      // branch's folder_data_sources row is removed by the FK cascade. No manual cleanup needed.
      await this.dataSourcesRepository.delete(dataSourceId);
    }

    // Setting data for audit logs
    RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
      userId: user.id,
      organizationId: user.organizationId,
      resourceId: dataSourceId,
      resourceName: dataSource.name,
      resourceData: {
        dataSourceKind: dataSource?.kind,
        dataSourceScope: dataSource?.scope,
        appId: dataSource?.app?.id || null,
        appVersionId: dataSource?.appVersionId,
      },
      metadata: {
        deletedAt: new Date().toISOString(),
      },
    });
    return;
  }

  async changeScope(dataSourceId: string, user: User) {
    await this.dataSourcesRepository.convertToGlobalSource(dataSourceId, user.organizationId);
  }

  async findOneByEnvironment(
    dataSourceId: string,
    organizationId: string,
    environmentId?: string,
    branchId?: string
  ): Promise<DataSource> {
    const dataSource = await this.dataSourcesUtilService.findOneByEnvironment(
      dataSourceId,
      environmentId,
      organizationId,
      branchId
    );
    return dataSource;
  }

  async testConnection(
    testDataSourceDto: TestDataSourceDto,
    organization_id: string,
    dataSourceId?: string,
    branchId?: string,
    context?: { dataSource?: DataSource; canEditDataSource?: boolean }
  ): Promise<object> {
    return await this.dataSourcesUtilService.testConnection(
      testDataSourceDto,
      organization_id,
      dataSourceId,
      branchId,
      context
    );
  }

  async testSampleDBConnection(testDataSourceDto: TestSampleDataSourceDto, user: User) {
    const { environment_id, dataSourceId } = testDataSourceDto;
    const dataSource = await this.dataSourcesUtilService.findOneByEnvironment(
      dataSourceId,
      environment_id,
      user.defaultOrganizationId
    );
    testDataSourceDto.options = dataSource.options;
    testDataSourceDto.kind = dataSource.kind;
    testDataSourceDto.plugin_id = dataSource.pluginId;
    return await this.dataSourcesUtilService.testConnection(testDataSourceDto, user.organizationId);
  }

  async getAuthUrl(getDataSourceOauthUrlDto: GetDataSourceOauthUrlDto, user: User): Promise<{ url: string }> {
    const organizationId = user.organizationId;
    const { organization_id, environment_id } = getDataSourceOauthUrlDto;

    if (organization_id && organization_id !== organizationId) {
      throw new ForbiddenException();
    }

    if (environment_id) {
      try {
        await this.appEnvironmentsUtilService.get(organizationId, environment_id);
      } catch {
        throw new NotFoundException('Environment not found');
      }
    }

    return this.dataSourcesUtilService.getAuthUrl({ ...getDataSourceOauthUrlDto, organization_id: organizationId });
  }

  async authorizeOauth2(
    dataSourceId: string,
    environmentId: string,
    authorizeDataSourceOauthDto: AuthorizeDataSourceOauthDto,
    user: User,
    canConfigureDataSource: boolean
  ) {
    const { code } = authorizeDataSourceOauthDto;

    const dataSource = await this.dataSourcesUtilService.findOneByEnvironment(
      dataSourceId,
      environmentId,
      user.organizationId
    );

    if (!dataSource) {
      throw new UnauthorizedException();
    }

    // Multi-auth off = shared token; rebinding it needs configure privilege. On = per-user, open to any app user.
    const isMultiAuthEnabled = !!dataSource.options?.['multiple_auth_enabled']?.value;
    if (!isMultiAuthEnabled && !canConfigureDataSource) {
      throw new ForbiddenException('You do not have permission to configure this data source');
    }

    await this.dataSourcesUtilService.authorizeOauth2(dataSource, code, user.id, environmentId, user.organizationId);
    return;
  }

  async findQueriesLinkedToDatasource(datasourceId: string, organizationId: string, branchId?: string) {
    const dataSourceDetails = await this.dataSourcesRepository.getQueriesByDatasourceId(
      datasourceId,
      organizationId,
      branchId || null
    );
    if (dataSourceDetails.length == 0) return { datasources: 0, dependent_queries: 0 };

    const queries = [];
    dataSourceDetails.forEach((datasourceDetail) => {
      const { dataQueries = [] } = datasourceDetail;
      if (dataQueries.length) queries.push(...dataQueries);
    });

    return { datasources: dataSourceDetails.length, dependent_queries: queries.length };
  }

  async findDatasourcesAndQueriesOfMarketplacePlugin(pluginId: string) {
    const dataSourcesByMarketplacePlugin = await this.dataSourcesRepository.getDatasourceByPluginId(pluginId);
    if (!dataSourcesByMarketplacePlugin.length) return { dependent_queries: 0 };

    const queries = [];
    dataSourcesByMarketplacePlugin?.forEach((datasource) => {
      if (datasource.dataQueries.length) queries.push(...datasource.dataQueries);
    });
    return {
      dependent_queries: queries.length,
    };
  }

  async invokeMethod(
    dataSource: DataSource,
    methodName: string,
    user: User,
    environmentId: string,
    args?: any,
    branchId?: string,
    resolvedOptions?: object
  ): Promise<QueryResult> {
    const service = await this.pluginsServiceSelector.getService(dataSource.pluginId, dataSource.kind);

    if (!service.invokeMethod) {
      throw new BadRequestException(`Plugin ${dataSource.kind} does not support method invocation`);
    }

    // Branch-aware: pass branchId for global DS option resolution
    const effectiveBranchId = dataSource.scope === DataSourceScopes.GLOBAL ? branchId || null : null;

    const dataSourceOptions = await this.appEnvironmentsUtilService.getOptions(
      dataSource.id,
      user.organizationId,
      environmentId,
      effectiveBranchId
    );

    const sourceOptions = await this.dataSourcesUtilService.parseSourceOptions(
      dataSourceOptions.options,
      user.organizationId,
      dataSourceOptions.environmentId,
      user,
      dataSourceOptions.id
    );

    if (sourceOptions['oauth_type'] !== 'tooljet_app') {
      sourceOptions['tj_redirect_host'] = await this.dataSourcesUtilService.resolveOAuthRedirectHost(
        user.organizationId
      );
    }

    const resolvedArgs = resolvedOptions
      ? await this.dataQueriesUtilService.parseQueryOptions(
          args,
          resolvedOptions,
          user.organizationId,
          environmentId,
          user
        )
      : args;

    try {
      const result = await service.invokeMethod(
        methodName,
        {
          user: { id: user?.id },
          app: { id: dataSource?.app?.id, isPublic: dataSource?.app?.isPublic },
          dataSourceDetails: {
            datasourceId: dataSource?.id,
            datasourcekind: dataSource?.kind,
            datasourceUpdatedAt: dataSourceOptions?.updatedAt,
            dataSourceOptionsEnvironmentId: dataSourceOptions?.environmentId,
          },
        },
        sourceOptions,
        resolvedArgs
      );
      return { status: 'ok', data: result };
    } catch (error) {
      if (error.constructor.name === 'OAuthUnauthorizedClientError') {
        const currentUserToken = sourceOptions['refresh_token']
          ? sourceOptions
          : this.getCurrentUserToken(sourceOptions['multiple_auth_enabled'], sourceOptions['tokenData'], user?.id);

        if (currentUserToken && currentUserToken['refresh_token']) {
          try {
            const accessTokenDetails = await service.refreshToken(sourceOptions);

            await this.dataSourcesUtilService.updateOAuthAccessToken(
              accessTokenDetails,
              dataSourceOptions.options,
              dataSource.id,
              user?.id,
              user?.organizationId,
              environmentId
            );

            // Re-fetch options to use the new token
            const updatedDataSourceOptions = await this.appEnvironmentsUtilService.getOptions(
              dataSource.id,
              user.organizationId,
              environmentId,
              branchId
            );

            const updatedSourceOptions = await this.dataSourcesUtilService.parseSourceOptions(
              updatedDataSourceOptions.options,
              user.organizationId,
              updatedDataSourceOptions.environmentId,
              user,
              updatedDataSourceOptions.id
            );

            // Retry invoke
            const result = await service.invokeMethod(
              methodName,
              {
                user: { id: user?.id },
                app: { id: dataSource?.app?.id, isPublic: dataSource?.app?.isPublic },
              },
              updatedSourceOptions,
              resolvedArgs
            );
            return { status: 'ok', data: result };
          } catch (refreshError) {
            // If refresh fails or retry fails, return original or new error data
            if (refreshError.constructor.name === 'QueryError') {
              return {
                status: 'failed',
                data: refreshError.data,
                errorMessage: refreshError.message,
                metadata: refreshError.metadata,
              };
            }

            return {
              status: 'failed',
              data: error.data,
              errorMessage: error.message,
              metadata: error.metadata,
            };
          }
        }
      }

      if (error.constructor.name === 'QueryError') {
        return {
          status: 'failed',
          data: error.data,
          errorMessage: error.message,
          metadata: error.metadata,
        };
      }
      throw error;
    }
  }

  protected getCurrentUserToken = (isMultiAuthEnabled: boolean, tokenData: any, userId: string) => {
    if (isMultiAuthEnabled) {
      if (!tokenData || !Array.isArray(tokenData)) return null;
      return userId ? tokenData.find((token: any) => token.user_id === userId) : tokenData[0];
    } else {
      return tokenData;
    }
  };

  async listDataSourcesV2(
    workspace: Organization,
    query: ListDataSourcesV2QueryDto,
    permissions?: UserPermissions
  ): Promise<ListDataSourcesV2ResponseDto> {
    const page = query.page ?? 1;
    const perPage = query.per_page ?? 20;
    if (query.environment_id) await this.resolveEnvironmentV2(workspace.id, query.environment_id);
    const { rows, totalCount } = await this.dataSourcesRepository.queryWorkspaceDataSources({
      organizationId: workspace.id,
      search: query.search,
      kind: query.kind,
      viewableIds: permissions ? viewableDataSourceIdsV2(permissions) : null,
      page,
      perPage,
    });
    return Object.assign(new ListDataSourcesV2ResponseDto(), {
      data: await this.toDataSourcesV2Response(workspace.id, rows, query.environment_id),
      pagination: toPagination(page, perPage, totalCount),
    });
  }

  async getDataSourceV2(
    workspace: Organization,
    dataSource: DataSource,
    query: GetDataSourceV2QueryDto
  ): Promise<DataSourceV2ResponseDto> {
    if (query.environment_id) await this.resolveEnvironmentV2(workspace.id, query.environment_id);
    const [response] = await this.toDataSourcesV2Response(
      workspace.id,
      [
        {
          id: dataSource.id,
          name: dataSource.name,
          kind: dataSource.kind,
          correlationId: dataSource.co_relation_id,
          type: dataSource.type,
        },
      ],
      query.environment_id
    );
    return response;
  }

  async listDataSourceQueriesV2(
    workspace: Organization,
    dataSource: DataSource,
    query: ListDataSourceQueriesV2QueryDto
  ): Promise<ListDataSourceQueriesV2ResponseDto> {
    const page = query.page ?? 1;
    const perPage = query.per_page ?? 20;
    const { rows, totalCount } = await this.dataSourcesRepository.queryDependentQueries(
      dataSource.id,
      workspace.id,
      page,
      perPage
    );
    return Object.assign(new ListDataSourceQueriesV2ResponseDto(), {
      data: rows.map(toDataSourceQueryV2Response),
      pagination: toPagination(page, perPage, totalCount),
    });
  }

  /** The dashboard's test of the stored options, bounded in time; resolved secrets never reach the response. */
  async testConnectionV2(
    workspace: Organization,
    dataSource: DataSource,
    dto: TestDataSourceConnectionV2Dto
  ): Promise<TestDataSourceConnectionV2ResponseDto> {
    const environmentId = await this.resolveEnvironmentV2(workspace.id, dto?.environment_id);
    const stored = await this.appEnvironmentsUtilService
      .getOptions(dataSource.id, workspace.id, environmentId)
      .catch((error) => {
        if (error instanceof ForbiddenException) return null;
        throw error;
      });
    if (!stored) {
      throw new UnprocessableEntityException({
        code: 'NO_CONFIGURATION',
        message: 'Data source has no configuration in this environment',
      });
    }
    const storedOptions: Record<string, StoredOption> =
      typeof stored.options === 'string' ? JSON.parse(stored.options) : (stored.options ?? {});

    let timer: NodeJS.Timeout;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Connection test timed out')), CONNECTION_TEST_TIMEOUT_MS);
    });
    let result: { status?: string; message?: string; supported?: boolean };
    try {
      result = await Promise.race([
        this.testConnection({ environment_id: environmentId }, workspace.id, dataSource.id, undefined, {
          dataSource,
          canEditDataSource: false,
        }),
        timeout,
      ]);
    } catch (error) {
      result = { status: 'failed', message: error?.message };
    } finally {
      clearTimeout(timer);
    }

    if (result?.supported === false) {
      throw new UnprocessableEntityException({
        code: 'TEST_NOT_SUPPORTED',
        message: 'This connector does not support connection tests',
      });
    }
    if (result?.status === 'ok') return toTestDataSourceConnectionV2Response('ok');

    const resolvedOptions = (await this.dataSourcesUtilService
      .parseSourceOptions(cloneDeep(storedOptions), workspace.id, environmentId, undefined, stored.id)
      .catch(() => ({}))) as Record<string, unknown>;
    const message = (result?.message || 'Connection test failed').trim();
    return toTestDataSourceConnectionV2Response(
      'failed',
      redactConnectionTestMessage(message, storedOptions, resolvedOptions)
    );
  }

  // A request's environment must be one of the workspace's; without one, the lowest-priority environment.
  private async resolveEnvironmentV2(organizationId: string, environmentId?: string): Promise<string> {
    const environments = await this.appEnvironmentsUtilService.getAllEnvironments(organizationId);
    if (environmentId) {
      if (!environments.some((environment) => environment.id === environmentId)) {
        throw new UnprocessableEntityException('environment_id does not reference an environment in this workspace');
      }
      return environmentId;
    }
    return [...environments].sort((a, b) => a.priority - b.priority)[0]?.id;
  }

  // Options ordered by environment priority; sample data sources expose none, as in the dashboard list.
  private async toDataSourcesV2Response(
    organizationId: string,
    rows: { id: string; name: string; kind: string; correlationId: string | null; type: string }[],
    environmentId?: string
  ): Promise<DataSourceV2ResponseDto[]> {
    const priorities = new Map(
      (await this.appEnvironmentsUtilService.getAllEnvironments(organizationId)).map((environment) => [
        environment.id,
        environment.priority,
      ])
    );
    const options = await this.dataSourcesRepository.findDefaultBranchOptions(
      organizationId,
      rows.filter((row) => row.type !== DataSourceTypes.SAMPLE).map((row) => row.id),
      environmentId
    );
    options.sort((a, b) => (priorities.get(a.environmentId) ?? 0) - (priorities.get(b.environmentId) ?? 0));
    return rows.map((row) =>
      toDataSourceV2Response(
        row,
        options.filter((option) => option.dataSourceId === row.id)
      )
    );
  }
}
