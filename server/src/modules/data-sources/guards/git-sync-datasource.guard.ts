import { BadRequestException, CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { dbTransactionWrap } from '@helpers/database.helper';
import { DataSource } from '@entities/data_source.entity';
import { DataSourceScopes } from '@modules/data-sources/constants';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { assertGitSyncCreateAllowedForOrg } from '@modules/git-sync-configs/guards/git-sync-edit-guard';
import { assertDataSourceEditAllowed } from './data-source-edit-rule';

export { assertDataSourceEditAllowed } from './data-source-edit-rule';
export type { DataSourceEditTarget } from './data-source-edit-rule';

/**
 * CREATE guard: a data source can't be created on the default branch when branching is enabled
 * (and no feature-branch creates when branching is disabled). is_synced isn't checked on create.
 * Branch comes from the `branch_id` query param.
 */
@Injectable()
export class GitSyncDataSourceCreateGuard implements CanActivate {
  constructor(protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const organizationId = request.user?.organizationId;
    if (!organizationId) return true;
    const branchId = request.query?.branch_id;
    await assertGitSyncCreateAllowedForOrg(this.gitSyncConfigsUtilService, organizationId, branchId, 'data source');
    return true;
  }
}

/**
 * EDIT guard: blocks editing a git-synced data source version on the default branch (and
 * feature-branch ops when branching is disabled). Resolves the DSV from `:id` + `branch_id`.
 */
@Injectable()
export class GitSyncDataSourceEditGuard implements CanActivate {
  constructor(
    protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService,
    protected readonly appEnvironmentUtilService: AppEnvironmentUtilService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const organizationId = request.user?.organizationId;
    const dataSourceId = request.params?.id;
    if (!organizationId || !dataSourceId) return true;
    const branchId = request.query?.branch_id;
    const environmentId = request.query?.environment_id;

    if (!branchId) await this.assertBranchNotRequired(organizationId, dataSourceId);

    await assertDataSourceEditAllowed(this.gitSyncConfigsUtilService, this.appEnvironmentUtilService, {
      organizationId,
      dataSourceId,
      branchId,
      environmentId,
      name: request.body?.name,
      options: request.body?.options,
    });
    return true;
  }

  /**
   * With git sync on, a global data source has one copy per branch. Without branch_id the write
   * would land on the default branch's copy (bypassing its lock) and the dirty flag couldn't tell
   * which copy changed. Local (app-scoped) data sources aren't branched, so they're exempt.
   */
  private async assertBranchNotRequired(organizationId: string, dataSourceId: string): Promise<void> {
    const { isEnabled } = await this.gitSyncConfigsUtilService.getDetails(organizationId);
    if (!isEnabled) return;
    const dataSource = await dbTransactionWrap((manager: EntityManager) =>
      manager.findOne(DataSource, { where: { id: dataSourceId }, select: ['id', 'scope'] })
    );
    if (dataSource?.scope !== DataSourceScopes.GLOBAL) return;
    throw new BadRequestException('branch_id is required to change a data source while git sync is enabled.');
  }
}
