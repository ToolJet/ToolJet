import { BadRequestException, CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { dbTransactionWrap } from '@helpers/database.helper';
import { DataSourceVersion } from '@entities/data_source_version.entity';
import { DataSource } from '@entities/data_source.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { DataSourceScopes } from '@modules/data-sources/constants';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { pluginEncryptedKeys, withEncryptedFlags } from '@modules/data-sources/util.service';
import {
  assertGitSyncEditAllowedForOrg,
  assertGitSyncCreateAllowedForOrg,
} from '@modules/git-sync-configs/guards/git-sync-edit-guard';

// OAuth-handshake keys that ride along with a save but aren't persisted data source content
// (see parseOptionsForOauthDataSource, which strips them after the token exchange) — irrelevant
// to whether this edit is "secrets only".
const OAUTH_FLOW_KEYS = new Set(['code', 'oauth2', 'provider', 'plugin_id']);

/**
 * True when every option in the incoming payload that actually differs from what's stored is
 * either an OAuth handshake key or encrypted (by the request, the plugin manifest or the stored option). Encrypted fields (client_secret,
 * password, ...) can never survive git sync's export/restore round trip in the first place
 * (sanitizeOptionsForGit drops any encrypted value without a workspace_constant), so allowing
 * their edit on a synced default branch doesn't let anything git-tracked drift — it just lets
 * users complete setup for a data source git sync could never fully carry.
 *
 * Only scalar (string/number/boolean) values are strictly diffed. Array/object-valued options
 * (headers, custom_auth_params, custom_query_params, access_token_custom_headers, ...) are
 * excluded from the check entirely: the frontend's key-value editor (HttpHeaders/index.js)
 * appends a fresh empty pair on any edit to the current last row, so the same field can arrive
 * structurally different on every save even with no meaningful change — these are config
 * plumbing, not git-tracked secrets, so they can't disqualify a secrets-only edit here.
 */
function isSecretsOnlyEdit(incomingOptions: unknown, storedOptions: Record<string, any> | undefined): boolean {
  if (!Array.isArray(incomingOptions)) return false;
  const stored = storedOptions || {};
  for (const option of incomingOptions) {
    const key = option?.['key'];
    if (!key || OAUTH_FLOW_KEYS.has(key)) continue;
    // encrypted arrives as either a boolean or the string "true" depending on the caller —
    // same defensive check used throughout workspace-git-sync-adapter.ts (sanitizeOptionsForGit,
    // restoreOptionsFromGit).
    if (option?.['encrypted'] === true || option?.['encrypted'] === 'true') continue;
    const value = option?.['value'];
    if (value !== null && typeof value === 'object') continue;
    const storedValue = stored[key]?.['value'];
    if (value !== storedValue) return false;
  }
  return true;
}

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

    // Without branch_id the edit touches the default (git-tracked) version, so check that version's
    // lock rather than an arbitrary one that could be an unsynced feature-branch version.
    let effectiveBranchId = branchId;
    if (!effectiveBranchId) {
      const defaultBranch = await dbTransactionWrap((manager: EntityManager) =>
        manager.findOne(WorkspaceBranch, {
          where: { organizationId, isDefault: true },
          select: ['id'],
        })
      );
      effectiveBranchId = defaultBranch?.id;
    }

    const dsv = await dbTransactionWrap((manager: EntityManager) =>
      manager.findOne(DataSourceVersion, {
        where: { dataSourceId, ...(effectiveBranchId ? { branchId: effectiveBranchId } : {}) },
        select: ['id', 'branchId', 'isSynced'],
      })
    );

    let secretsOnly = false;
    if (dsv?.isSynced && Array.isArray(request.body?.options)) {
      const [storedOptions, dataSource] = await Promise.all([
        this.appEnvironmentUtilService.getOptions(
          dataSourceId,
          organizationId,
          environmentId,
          dsv.branchId ?? effectiveBranchId
        ),
        dbTransactionWrap((manager: EntityManager) =>
          manager.findOne(DataSource, {
            where: { id: dataSourceId },
            select: ['id', 'name', 'pluginId'],
          })
        ),
      ]);
      const nameUnchanged = request.body?.name === undefined || request.body.name === dataSource?.name;
      const encryptedKeys = await dbTransactionWrap((manager: EntityManager) =>
        pluginEncryptedKeys(dataSource?.pluginId, manager)
      );
      const options = withEncryptedFlags(request.body.options, encryptedKeys, storedOptions?.options);
      secretsOnly = nameUnchanged && isSecretsOnlyEdit(options, storedOptions?.options);
    }

    await assertGitSyncEditAllowedForOrg(
      this.gitSyncConfigsUtilService,
      organizationId,
      {
        branchId: dsv?.branchId ?? effectiveBranchId,
        isSynced: !!dsv?.isSynced,
        secretsOnly,
      },
      'data source'
    );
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
