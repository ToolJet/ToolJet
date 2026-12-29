import {
  LibraryPinWrite,
  lockLibraryPins,
  readLibraryConsumerForWrite,
  relockLibraryConsumers,
  setsLibraryReference,
  writeTouchesLibrary,
} from '@modules/query-library/locking';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  NotImplementedException,
} from '@nestjs/common';
import { EntityManager, EntityNotFoundError, In, Not } from 'typeorm';
import { User } from 'src/entities/user.entity';
import { DataSource } from 'src/entities/data_source.entity';
import { dbTransactionWrap } from 'src/helpers/database.helper';
import { Response } from 'express';
import { DataQueryRepository } from './repository';
import { decamelizeKeys } from 'humps';
import { serializeDataQueries } from './serialization.helper';
import {
  AddToLibraryDto,
  CreateDataQueryDto,
  IUpdatingReferencesOptions,
  ListTablesDto,
  RunDataQueryDto,
  RunLibraryQueryDto,
  UpdateDataQueryDto,
} from './dto';
import { LIBRARY_KIND, LibraryRunCaller } from './library/library-query.util';
import { AppAbility } from '@modules/app/decorators/ability.decorator';
import { FEATURE_KEY } from './constants';
import { isEmpty } from 'lodash';
import { DataQuery } from '@entities/data_query.entity';
import { DataSourcesRepository } from '@modules/data-sources/repository';
import { IDataQueriesService, QueryCreateContext, QueryUpdateContext, QueryDeleteContext } from './interfaces/IService';
import { App } from '@entities/app.entity';

import { assertLibraryConsumerOptions } from './library/add-to-library.util';
import { QueryLibraryService } from '@modules/query-library/service';
import { RequestContext } from '@modules/request-context/service';
import { DataQueriesUtilService } from '@modules/data-queries/util.service';

import { AppValidationService } from '@modules/app-validation/service';
import { lockForValidation } from '@modules/app-validation/lock';
import { QueryWrite } from '@modules/app-validation/types';
import { DataQueryExecutionOptions } from './interfaces/IUtilService';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { assertGitSyncEditAllowedForOrg } from '@modules/git-sync-configs/guards/git-sync-edit-guard';
import { AppVersion } from '@entities/app_version.entity';

/** Maps a run request's cache instruction to execution options. Ignored by editions without a cache. */
export function runExecutionOptions(dto: RunDataQueryDto): DataQueryExecutionOptions | undefined {
  return dto?.cacheControl === 'refresh' ? { responseCache: { refresh: true, clearAll: true } } : undefined;
}

@Injectable()
export class DataQueriesService implements IDataQueriesService {
  constructor(
    protected readonly dataQueryRepository: DataQueryRepository,
    protected readonly dataQueryUtilService: DataQueriesUtilService,
    protected readonly dataSourceRepository: DataSourcesRepository,
    protected readonly appValidationService: AppValidationService,
    protected readonly queryLibraryService: QueryLibraryService,
    protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService
  ) {}

  /**
   * Hook called before query creation - override in EE to capture state for history
   */
  protected async beforeQueryCreate(
    user: User,
    dataSource: DataSource,
    dataQueryDto: CreateDataQueryDto
  ): Promise<QueryCreateContext | null> {
    return null; // No-op in CE, EE overrides
  }

  /**
   * Hook called after query creation - override in EE to queue history
   */
  protected async afterQueryCreate(
    context: QueryCreateContext | null,
    createdQuery: any,
    user: User,
    appVersionId: string,
    userId?: string,
    operationTimestamp?: number
  ): Promise<void> {
    // No-op in CE, EE overrides to capture history
  }

  /**
   * Hook called before query update - override in EE to capture state for history
   */
  protected async beforeQueryUpdate(
    user: User,
    versionId: string,
    dataQueryId: string,
    updateDataQueryDto: UpdateDataQueryDto
  ): Promise<QueryUpdateContext | null> {
    return null; // No-op in CE, EE overrides
  }

  /**
   * Hook called after query update - override in EE to queue history
   */
  protected async afterQueryUpdate(
    context: QueryUpdateContext | null,
    user: User,
    versionId: string,
    updateDataQueryDto: UpdateDataQueryDto,
    userId?: string,
    operationTimestamp?: number
  ): Promise<void> {
    // No-op in CE, EE overrides to capture history
  }

  /**
   * Hook called before query deletion - override in EE to capture state for history
   */
  protected async beforeQueryDelete(dataQueryId: string): Promise<QueryDeleteContext | null> {
    return null; // No-op in CE, EE overrides
  }

  /**
   * Hook called after query deletion - override in EE to queue history
   */
  protected async afterQueryDelete(
    context: QueryDeleteContext | null,
    dataQueryId: string,
    appVersionId: string | null,
    userId?: string,
    operationTimestamp?: number
  ): Promise<void> {
    // No-op in CE, EE overrides to capture history
  }

  // Serialises name checks per app version so two concurrent creates/renames cannot
  // both pass the existence check. Lock auto-releases at txn end.
  protected async assertUniqueQueryName(
    manager: EntityManager,
    appVersionId: string,
    name: string,
    excludeQueryId?: string
  ): Promise<void> {
    if (!appVersionId || !name) return;

    await lockForValidation(manager, 'data_query_name', appVersionId);

    const where: any = { appVersionId, name };
    if (excludeQueryId) where.id = Not(excludeQueryId);

    const conflict = await manager.findOne(DataQuery, { where, select: ['id'] });
    if (conflict) {
      throw new ConflictException(`A query named "${name}" already exists in this app version`);
    }
  }

  // Running a library consumer needs the licence.
  protected async assertLibraryConsumerAccess(organizationId: string, kind?: string): Promise<void> {
    if (kind === LIBRARY_KIND) await this.queryLibraryService.assertEnabled(organizationId);
  }

  // Writing one needs it only when the write sets or changes the library reference: edits that carry the reference
  // along (rename, other options, moving off the library) keep working without it, like Modules. A set or changed
  // reference also needs the builder to be able to use the library query's data source, as on the library page.
  protected async lockLibraryConsumers(manager: EntityManager, user: User, writes: LibraryPinWrite[]): Promise<void> {
    if (setsLibraryReference(writes)) await this.queryLibraryService.assertEnabled(user.organizationId);
    for (const snapshot of await lockLibraryPins(manager, user.organizationId, writes)) {
      await this.queryLibraryService.authorizeDataSource(user, snapshot.dataSourceId, manager);
    }
  }

  async getAll(user: User, app: App, versionId: string, mode?: string) {
    const queries = await this.dataQueryRepository.getAll(versionId, mode);
    return { data_queries: serializeDataQueries(queries) };
  }

  async create(user: User, dataSource: DataSource, dataQueryDto: CreateDataQueryDto) {
    const { kind, name, options, app_version_id: appVersionId } = dataQueryDto;

    await this.dataQueryUtilService.validateQueryActionsAgainstEnvironment(
      user.organizationId,
      appVersionId,
      'You cannot create queries in the promoted version.'
    );

    const context = await this.beforeQueryCreate(user, dataSource, dataQueryDto);

    const result = await dbTransactionWrap(async (manager: EntityManager) => {
      await this.assertUniqueQueryName(manager, appVersionId, name);

      // After the advisory lock, so a parallel create of the same name cannot also pass.
      await this.appValidationService.check(
        'queries',
        [{ op: 'create', id: 'new', data: { name, kind, dataSourceId: dataSource.id, options } } as QueryWrite],
        { appVersionId, organizationId: user.organizationId, manager }
      );

      await this.lockLibraryConsumers(manager, user, [{ kind: dataSource.kind, options }]);
      const dataQuery = await this.dataQueryRepository.createOne(
        {
          name,
          options,
          dataSourceId: dataSource.id,
          appVersionId,
        },
        manager
      );

      const decamelizedQuery = decamelizeKeys({ ...dataQuery, kind });

      decamelizedQuery['options'] = dataQuery.options;

      return decamelizedQuery;
    });

    const operationTimestamp = Date.now();
    this.afterQueryCreate(context, result, user, appVersionId, user?.id, operationTimestamp).catch((err) =>
      console.error('[AppHistory] Fire-and-forget afterQueryCreate failed:', err.message)
    );

    return result;
  }

  async update(
    user: User,
    versionId: string,
    dataQueryId: string,
    updateDataQueryDto: UpdateDataQueryDto,
    dataSourceKind?: string
  ) {
    const { name, options } = updateDataQueryDto;
    const touchesLibrary = writeTouchesLibrary([dataSourceKind], [{ kind: dataSourceKind, options }]);

    await this.dataQueryUtilService.validateQueryActionsAgainstEnvironment(
      user.organizationId,
      versionId,
      'You cannot update queries in the promoted version.'
    );

    const context = await this.beforeQueryUpdate(user, versionId, dataQueryId, updateDataQueryDto);

    await dbTransactionWrap(async (manager: EntityManager) => {
      // Scoped to the URL's version: the guards and the promoted-version check above ran
      // against it, so a query of any other version (or app) must be unreachable here.
      const existing = touchesLibrary
        ? await readLibraryConsumerForWrite(manager, { id: dataQueryId, appVersionId: versionId }, options)
        : await manager.findOne(DataQuery, {
            where: { id: dataQueryId, appVersionId: versionId },
            select: ['id', 'appVersionId', 'name', 'dataSourceId'],
          });
      if (!existing) {
        throw new NotFoundException('Data query not found');
      }
      if (name !== undefined && existing.name !== name) {
        await this.assertUniqueQueryName(manager, existing.appVersionId, name, dataQueryId);
      }

      const touched = Object.keys({ ...(name !== undefined && { name }), ...(options !== undefined && { options }) });
      await this.appValidationService.check(
        'queries',
        [
          {
            op: 'update',
            id: existing.id,
            data: { name: name ?? existing.name, options, dataSourceId: existing.dataSourceId },
            touched,
          } as QueryWrite,
        ],
        { appVersionId: existing.appVersionId, organizationId: user.organizationId, manager }
      );

      if (touchesLibrary && options !== undefined)
        await this.lockLibraryConsumers(manager, user, [
          { kind: existing.dataSource?.kind, options, previous: existing },
        ]);
      await this.dataQueryRepository.updateOne(dataQueryId, { name, options }, manager);
    });

    const operationTimestamp = Date.now();
    this.afterQueryUpdate(context, user, versionId, updateDataQueryDto, user?.id, operationTimestamp).catch((err) =>
      console.error('[AppHistory] Fire-and-forget afterQueryUpdate failed:', err.message)
    );
  }

  // Moves an app query's logic into the workspace query library (copy + save v1) and turns the app query into a
  // consumer pinned to v1, all in one transaction. `dto.sourceOptions` must equal the stored row, so a stale client
  // can't convert something other than what the builder sees; the kept app-level keys come from the stored row.
  async addToLibrary(
    user: User,
    app: App,
    dataQueryId: string,
    versionId: string,
    dto: AddToLibraryDto
  ): Promise<{
    query: { id: string; name: string; kind: 'library'; data_source_id: string; options: Record<string, unknown> };
    libraryQueryId: string;
    libraryVersionId: string;
  }> {
    throw new NotImplementedException('Query Library is unavailable');
  }

  async delete(dataQueryId: string, versionId: string) {
    const historyUserId = (RequestContext.currentContext?.req as any)?.user?.id;
    const context = await this.beforeQueryDelete(dataQueryId);

    await dbTransactionWrap(async (manager: EntityManager) => {
      // Scoped to the URL's version, like update: the route's guards authorised that
      // version, so a query of any other version (or app) is a 404, not a deletion.
      const stored = await manager.findOne(DataQuery, {
        where: { id: dataQueryId, appVersionId: versionId },
        select: ['id', 'name', 'appVersionId'],
      });
      if (!stored) {
        throw new NotFoundException('Data query not found');
      }
      // Reports handlers that still run this query; deleting is still allowed.
      await this.appValidationService.check(
        'queries',
        [{ op: 'delete', id: stored.id, data: { name: stored.name } } as QueryWrite],
        { appVersionId: stored.appVersionId, manager }
      );

      await this.dataQueryRepository.deleteDataQueryEvents(dataQueryId, manager);
      await this.dataQueryRepository.deleteOne(dataQueryId);
    });

    const operationTimestamp = Date.now();
    const appVersionId = (context as any)?.appVersionId || null;
    this.afterQueryDelete(context, dataQueryId, appVersionId, historyUserId, operationTimestamp).catch((err) =>
      console.error('[AppHistory] Fire-and-forget afterQueryDelete failed:', err.message)
    );
  }

  async bulkUpdateQueryOptions(user: User, versionId: string, dataQueriesOptions: IUpdatingReferencesOptions[]) {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      let stored: DataQuery[] = [];
      for (const { id } of dataQueriesOptions) {
        // Scope to the authorized version; a query from any other app must be rejected (IDOR).
        const query = await this.dataQueryRepository.findOne({
          where: { id, appVersionId: versionId, dataSource: { organizationId: user.organizationId } },
          relations: ['dataSource'],
        });
        if (!query) {
          throw new ForbiddenException('You do not have permission to access this resource');
        }
        stored.push(query);
      }

      const libraryWrites = (rows: DataQuery[]): LibraryPinWrite[] =>
        rows.map((query, i) => ({
          kind: query.dataSource?.kind,
          options: dataQueriesOptions[i].options,
          previous: query,
        }));
      if (
        writeTouchesLibrary(
          stored.map((query) => query.dataSource?.kind),
          libraryWrites(stored)
        )
      ) {
        stored = await relockLibraryConsumers(manager, user.organizationId, versionId, dataQueriesOptions);
        await this.lockLibraryConsumers(manager, user, libraryWrites(stored));
      }

      if (stored.length) {
        const writes: QueryWrite[] = dataQueriesOptions.map(({ id, options }, position) => ({
          op: 'update',
          id,
          data: {
            name: stored[position].name,
            dataSourceId: stored[position].dataSourceId,
            options: options as Record<string, any>,
          },
          touched: ['options'],
        }));
        await this.appValidationService.check('queries', writes, {
          appVersionId: stored[0].appVersionId,
          organizationId: user.organizationId,
          manager,
        });
      }

      for (const { id, options } of dataQueriesOptions) {
        await this.dataQueryRepository.updateOne(id, { options }, manager);
      }
      if (!dataQueriesOptions.length) {
        return [];
      }
      return await this.dataQueryRepository.getMany(
        { id: In(dataQueriesOptions.map((query) => query.id)) },
        [],
        manager
      );
    });
  }

  async runQueryOnBuilder(
    user: User,
    dataQueryId: string,
    environmentId: string,
    updateDataQueryDto: RunDataQueryDto,
    ability: AppAbility,
    dataSource: DataSource,
    response: Response,
    mode?: string,
    app?: App,
    appAbility?: AppAbility
  ) {
    const { options, resolvedOptions } = updateDataQueryDto;

    const dataQuery = await this.dataQueryRepository.getOneById(dataQueryId, {
      dataSource: true,
      appVersion: true,
    });

    await this.assertLibraryConsumerAccess(
      app?.organizationId ?? dataQuery.dataSource?.organizationId ?? user.organizationId,
      dataQuery.dataSource?.kind
    );

    await this.applyAuthoredRunOptions(user, dataQuery, options, ability, dataSource, response, mode, app, appAbility);

    return this.runAndGetResult(
      user,
      dataQuery,
      resolvedOptions,
      response,
      environmentId,
      mode,
      app,
      runExecutionOptions(updateDataQueryDto)
    );
  }

  /**
   * The editor-run authoring convenience: when this caller may author the query, the posted options replace
   * the saved ones (saved unless the upgrade gate pauses writes) and are used for this run. Shared by query
   * runs and streaming queries opened from the editor.
   */
  async applyAuthoredRunOptions(
    user: User,
    dataQuery: DataQuery,
    options: object,
    ability: AppAbility,
    dataSource: DataSource,
    response: Response,
    mode?: string,
    app?: App,
    appAbility?: AppAbility
  ): Promise<void> {
    // Persisting options on run is an EDITOR authoring convenience.
    // This endpoint is also hit by app preview, and there the user is consuming, not editing,
    // so the loaded options must NOT be written back. An app-pinned session (an app token, or an AI connection made
    // for one app) is read-only whatever the mode.
    // The released version (App.currentVersionId) is frozen too: a non-UI client (MCP/PAT) can hit
    // this endpoint directly, so skip the write-back when the query's version is the released one.
    // Only the authoring persist is gated — the query still executes below.
    const isReleasedVersion = !!app?.currentVersionId && dataQuery.appVersionId === app.currentVersionId;
    if (
      mode !== 'view' &&
      appAbility?.can(FEATURE_KEY.UPDATE_ONE, App) &&
      !user.patAppId &&
      !user.oauthAppId &&
      !isReleasedVersion &&
      ability.can(FEATURE_KEY.UPDATE_ONE, DataSource, dataSource.id) &&
      !isEmpty(options) &&
      (await this.isGitSyncEditAllowed(user.organizationId, dataQuery.appVersion))
    ) {
      assertLibraryConsumerOptions(dataQuery.dataSource?.kind, dataQuery.options, options);
      // Validated before the pause check below, so invalid options are rejected the same way during an upgrade.
      const optionsToSave = this.prepareOptionsSavedOnRun(options);
      // The upgrade gate pauses writes (migration-gate.middleware.ts): the save would wait on the data
      // phase's row locks until lock_timeout, so the run uses the posted options without saving them.
      if (!response?.locals?.writesPaused) {
        const kind = dataQuery.dataSource?.kind;
        if (writeTouchesLibrary([kind], [{ kind, options: optionsToSave, previous: dataQuery }]))
          await dbTransactionWrap(async (manager: EntityManager) => {
            const stored = await readLibraryConsumerForWrite(manager, { id: dataQuery.id }, optionsToSave);
            if (!stored) throw new EntityNotFoundError(DataQuery, { id: dataQuery.id });
            await this.lockLibraryConsumers(manager, user, [
              { kind: stored.dataSource?.kind, options: optionsToSave, previous: stored },
            ]);
            await this.dataQueryRepository.updateOne(dataQuery.id, { options: optionsToSave }, manager);
          });
        else await this.dataQueryRepository.updateOne(dataQuery.id, { options: optionsToSave });
      }
      dataQuery['options'] = optionsToSave;
    }
  }

  /**
   * Called when an editor run may author the query, i.e. its posted options replace the saved ones. That holds
   * even while the upgrade gate pauses writes and nothing is saved: the run then uses these options in memory.
   * Editions apply the save-time rules here (throwing to reject the run) so a run never stores, or runs with,
   * options a save would refuse. Runs that may not author the query (view mode, the released version, app-scoped
   * tokens, read-only git-sync versions) ignore their posted options and never call this.
   */
  protected prepareOptionsSavedOnRun(options: object): object {
    return options;
  }

  // GitSyncQueryEditGuard's rule as a check: read-only versions still run, but don't persist options.
  private async isGitSyncEditAllowed(organizationId: string, appVersion: AppVersion): Promise<boolean> {
    if (!appVersion) return true;
    try {
      await assertGitSyncEditAllowedForOrg(
        this.gitSyncConfigsUtilService,
        organizationId,
        { branchId: appVersion.branchId, status: appVersion.status, isSynced: appVersion.isSynced },
        'query'
      );
      return true;
    } catch (error) {
      if (error instanceof ForbiddenException) return false;
      throw error;
    }
  }

  async runQueryForApp(
    user: User,
    dataQueryId: string,
    updateDataQueryDto: RunDataQueryDto,
    response: Response,
    app?: App
  ) {
    const { resolvedOptions } = updateDataQueryDto;

    const dataQuery = await this.dataQueryRepository.getOneById(dataQueryId, {
      dataSource: true,
      appVersion: true,
    });

    return this.runAndGetResult(
      user,
      dataQuery,
      resolvedOptions,
      response,
      undefined,
      'view',
      app,
      runExecutionOptions(updateDataQueryDto)
    );
  }

  // `user` is used by the EE override to apply query-level permissions on the consumer query.

  async getLibraryDefinition(consumerQueryId: string, app: App, user?: User): Promise<object> {
    throw new NotImplementedException('Query Library is unavailable');
  }

  async runLibraryQuery(
    user: User,
    consumerQueryId: string,
    dto: RunLibraryQueryDto,
    response: Response,
    app: App,
    environmentId?: string,
    caller: LibraryRunCaller = 'app'
  ): Promise<object> {
    throw new NotImplementedException('Query Library is unavailable');
  }

  async preview(user: User, dataQuery: DataQuery, environmentId: string, options: any, response: Response, app?: App) {
    return this.runAndGetResult(user, dataQuery, options, response, environmentId, undefined, app);
  }

  protected async runAndGetResult(
    user: User,
    dataQuery: DataQuery,
    resolvedOptions: object,
    response: Response,
    environmentId?: string,
    mode?: string,
    app?: App,
    opts?: DataQueryExecutionOptions
  ): Promise<object> {
    await this.assertLibraryConsumerAccess(
      app?.organizationId ?? dataQuery.dataSource?.organizationId ?? user?.organizationId,
      dataQuery.dataSource?.kind
    );
    let result = {};

    try {
      result = await this.dataQueryUtilService.runQuery(
        user,
        dataQuery,
        resolvedOptions,
        response,
        environmentId,
        mode,
        app,
        opts
      );
    } catch (error) {
      if (error.constructor.name === 'QueryError') {
        result = {
          status: 'failed',
          message: error?.message,
          description: error?.description,
          data: error?.data,
          metadata: error?.metadata,
        };
      } else {
        console.error(error);
        result = {
          status: 'failed',
          message: error?.message || 'Internal server error',
          description: error?.message,
          data: error?.data || {},
        };
      }
    }

    return result;
  }

  async listTablesForApp(
    user: User,
    dataSource: DataSource,
    environmentId: string,
    branchId?: string,
    listTablesOptions?: ListTablesDto
  ) {
    let result = {};
    try {
      result = await this.dataQueryUtilService.listTables(user, dataSource, environmentId, branchId, listTablesOptions);
    } catch (error) {
      if (error.constructor.name === 'QueryError') {
        result = {
          status: 'failed',
          message: error?.message,
          description: error?.description,
          data: error?.data,
        };
      } else {
        console.error(error);
        result = {
          status: 'failed',
          message: 'Internal server error',
          description: error?.message,
          data: {},
        };
      }
    }
    return result;
  }

  async changeQueryDataSource(user: User, queryId: string, dataSource: DataSource, newDataSourceId: string) {
    return dbTransactionWrap(async (manager: EntityManager) => {
      const newDataSource = await this.dataSourceRepository.findOneOrFail({
        where: { id: newDataSourceId, organizationId: user.organizationId },
      });
      // FIXME: Disabling this check as workflows can change data source of a query with different kind
      // if (dataSource.kind !== newDataSource.kind && dataSource) {
      //   throw new BadRequestException();
      // }

      const touchesLibrary = writeTouchesLibrary([dataSource?.kind, newDataSource.kind], []);
      const stored = touchesLibrary
        ? await readLibraryConsumerForWrite(manager, { id: queryId })
        : await manager.findOne(DataQuery, {
            where: { id: queryId },
            select: ['id', 'name', 'appVersionId'],
          });
      if (stored) {
        // Kind mismatch only warns here: workflows legitimately move queries across kinds.
        await this.appValidationService.check(
          'queries',
          [
            {
              op: 'update',
              id: stored.id,
              data: { name: stored.name, kind: dataSource?.kind, dataSourceId: newDataSourceId },
              touched: ['dataSourceId'],
            } as QueryWrite,
          ],
          { appVersionId: stored.appVersionId, organizationId: user.organizationId, manager }
        );
      }

      if (touchesLibrary && stored)
        await this.lockLibraryConsumers(manager, user, [
          { kind: newDataSource.kind, options: stored.options, previous: stored },
        ]);
      return this.dataQueryRepository.updateOne(queryId, { dataSourceId: newDataSource.id }, manager);

      // TODO: Audit logs
    });
  }
}
