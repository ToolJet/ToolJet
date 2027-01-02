import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import {
  assertGitSyncCreateAllowedForOrg,
  assertGitSyncEditAllowedForOrg,
} from '@modules/git-sync-configs/guards/git-sync-edit-guard';

const TABLE_LABEL = 'table';

interface SchemaRouteRequest {
  user?: { organizationId?: string; branchId?: string | null };
  params?: { tableName?: string; tableId?: string };
}

/**
 * Create table: blocked on the default branch in multi-branch mode, and whenever the git licence lapsed.
 * The branch is `user.branchId`, which the JWT strategy resolves from `?branch_id=` (else the default branch).
 * Applies to schema authoring only, never to data writes, the proxy, promote or seed.
 */
@Injectable()
export class TjdbSchemaCreateGuard implements CanActivate {
  constructor(protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user } = context.switchToHttp().getRequest<SchemaRouteRequest>();
    if (!user?.organizationId) return true;
    await assertGitSyncCreateAllowedForOrg(
      this.gitSyncConfigsUtilService,
      user.organizationId,
      user.branchId,
      TABLE_LABEL
    );
    return true;
  }
}

/**
 * Edit, drop, column, foreign key, raw-SQL migration and revert: blocked on the default branch in multi-branch
 * mode while the table's development relation is synced with git, and whenever the git licence lapsed.
 * A table with no development relation on the branch counts as unsynced; the controller answers the 404.
 */
@Injectable()
export class TjdbSchemaEditGuard implements CanActivate {
  constructor(
    protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService,
    protected readonly manager: EntityManager
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user, params } = context.switchToHttp().getRequest<SchemaRouteRequest>();
    if (!user?.organizationId) return true;

    const isSynced = await this.isDevelopmentRelationSynced(user.organizationId, user.branchId, params);
    await assertGitSyncEditAllowedForOrg(
      this.gitSyncConfigsUtilService,
      user.organizationId,
      { branchId: user.branchId, isSynced },
      TABLE_LABEL
    );
    return true;
  }

  private async isDevelopmentRelationSynced(
    organizationId: string,
    branchId: string | null | undefined,
    params: SchemaRouteRequest['params']
  ): Promise<boolean> {
    // Both routes address the table by one of the two; the SQL differs only in the column it matches.
    const [tableMatch, tableKey] = params?.tableId
      ? ['it.id = $2', params.tableId]
      : ['COALESCE(r.table_name, it.table_name) = $2', params?.tableName];
    if (!tableKey || !branchId) return false;

    const rows: Array<{ is_synced: boolean }> = await this.manager.query(
      `SELECT r.is_synced
         FROM internal_table_relations r
         JOIN internal_tables it ON it.id = r.internal_table_id
         JOIN app_environments e ON e.id = r.environment_id
        WHERE it.organization_id = $1 AND ${tableMatch} AND it.deleted_at IS NULL
          AND r.branch_id = $3 AND r.dropped_at IS NULL AND e.priority = 1
        LIMIT 1`,
      [organizationId, tableKey, branchId]
    );
    return rows[0]?.is_synced === true;
  }
}
