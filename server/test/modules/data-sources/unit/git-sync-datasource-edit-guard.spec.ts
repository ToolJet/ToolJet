/**
 * GitSyncDataSourceEditGuard — when is branch_id required on a data source update/delete?
 *
 * With git sync on, a global data source has one copy per branch, so a write without branch_id
 * can't tell which copy it edits and is rejected. With git sync off (or for a local data source)
 * there's only the default copy, so the write goes through without branch_id.
 *
 * @group gitsync
 */
import { BadRequestException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { DataSource } from '@entities/data_source.entity';
import { Plugin } from '@entities/plugin.entity';
import { DataSourceVersion } from '@entities/data_source_version.entity';
import { DataSourceScopes } from '@modules/data-sources/constants';
import { GitSyncDataSourceEditGuard } from '@modules/data-sources/guards/git-sync-datasource.guard';

const findOne = jest.fn();
jest.mock('@helpers/database.helper', () => ({
  dbTransactionWrap: (fn: (manager: unknown) => unknown) => fn({ findOne }),
}));

type Request = {
  user?: { organizationId?: string };
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: object;
};

const ctx = (request: Request): ExecutionContext =>
  ({ switchToHttp: () => ({ getRequest: () => request }) }) as unknown as ExecutionContext;

const gitDetails = (isEnabled: boolean) => ({
  isEnabled,
  isMultiBranchingEnabled: isEnabled,
  options: { defaultBranch: { id: 'branch-default' } },
});

describe('GitSyncDataSourceEditGuard — branch_id requirement', () => {
  let util: { isGitEditLocked: jest.Mock; getDetails: jest.Mock };
  let guard: GitSyncDataSourceEditGuard;

  const mockLookups = (scope: DataSourceScopes, dsv: Partial<DataSourceVersion> | null) =>
    findOne.mockImplementation(async (entity: unknown) =>
      entity === DataSource ? { id: 'ds-1', scope } : entity === DataSourceVersion ? dsv : null
    );

  const update = (query: Record<string, string> = {}) =>
    guard.canActivate(ctx({ user: { organizationId: 'org-1' }, params: { id: 'ds-1' }, query }));

  beforeEach(() => {
    util = { isGitEditLocked: jest.fn().mockResolvedValue(false), getDetails: jest.fn() };
    guard = new GitSyncDataSourceEditGuard(util as never, { getOptions: jest.fn() } as never);
  });

  afterEach(() => jest.resetAllMocks());

  describe('with git sync off', () => {
    beforeEach(() => util.getDetails.mockResolvedValue(gitDetails(false)));

    it('should allow a global data source update without branch_id (it lands on the default copy)', async () => {
      mockLookups(DataSourceScopes.GLOBAL, { id: 'dsv-default', branchId: 'branch-default', isSynced: false });

      await expect(update()).resolves.toBe(true);
      // The scope lookup is skipped entirely: branch_id only matters when git sync is on.
      expect(findOne).not.toHaveBeenCalledWith(DataSource, expect.objectContaining({ select: ['id', 'scope'] }));
    });
  });

  describe('with git sync on', () => {
    beforeEach(() => util.getDetails.mockResolvedValue(gitDetails(true)));

    it('should reject a global data source update without branch_id', async () => {
      mockLookups(DataSourceScopes.GLOBAL, { id: 'dsv-default', branchId: 'branch-default', isSynced: true });

      await expect(update()).rejects.toBeInstanceOf(BadRequestException);
      expect(findOne).not.toHaveBeenCalledWith(DataSourceVersion, expect.anything());
    });

    it('should allow a local (app-scoped) data source update without branch_id', async () => {
      mockLookups(DataSourceScopes.LOCAL, { id: 'dsv-local', branchId: null, isSynced: false });

      await expect(update()).resolves.toBe(true);
    });

    it('should not check the scope when branch_id is given', async () => {
      mockLookups(DataSourceScopes.GLOBAL, { id: 'dsv-feature', branchId: 'branch-feature', isSynced: false });

      await expect(update({ branch_id: 'branch-feature' })).resolves.toBe(true);
      expect(findOne).not.toHaveBeenCalledWith(DataSource, expect.objectContaining({ select: ['id', 'scope'] }));
    });

    it.each([
      ['allow', 'an option the plugin manifest marks as encrypted', 'apiKey', true],
      ['reject', 'any other option', 'region', false],
    ])('should %s an edit of %s on a synced default branch', async (_outcome, _label, key, allowed) => {
      const manifest = { properties: { token: { key: 'apiKey', type: 'password' } } };
      findOne.mockImplementation(async (entity: unknown) => {
        if (entity === DataSource) return { id: 'ds-1', pluginId: 'plugin-1' };
        if (entity === Plugin) return { manifestFile: { data: Buffer.from(JSON.stringify(manifest)) } };
        return entity === DataSourceVersion ? { id: 'dsv', branchId: 'branch-default', isSynced: true } : null;
      });
      const options = [{ key, value: 'new', encrypted: false }];
      const query = { branch_id: 'branch-default' };

      const edit = guard.canActivate(
        ctx({ user: { organizationId: 'org-1' }, params: { id: 'ds-1' }, query, body: { options } })
      );

      await (allowed ? expect(edit).resolves.toBe(true) : expect(edit).rejects.toBeInstanceOf(ForbiddenException));
    });
  });
});
