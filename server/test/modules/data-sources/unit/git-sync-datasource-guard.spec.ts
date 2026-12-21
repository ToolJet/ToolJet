import 'reflect-metadata';
import { ExecutionContext } from '@nestjs/common';

// The guard resolves entities through dbTransactionWrap and delegates the lock decision to
// assertGitSyncEditAllowedForOrg. Mock both so the test can assert which data source version's
// lock state the guard forwards when the request omits branch_id.
const mockManager = { findOne: jest.fn() };
jest.mock('@helpers/database.helper', () => ({
  dbTransactionWrap: (fn: any) => fn(mockManager),
}));
const assertGitSyncEditAllowedForOrg = jest.fn();
jest.mock('@modules/git-sync-configs/guards/git-sync-edit-guard', () => ({
  assertGitSyncEditAllowedForOrg: (...args: any[]) => assertGitSyncEditAllowedForOrg(...args),
  assertGitSyncCreateAllowedForOrg: jest.fn(),
}));

// Test setup already loads the data-sources module graph, so load the guard (and the entities it
// compares against) in a fresh registry where the mocks above apply.
let GitSyncDataSourceEditGuard: typeof import('@modules/data-sources/guards/git-sync-datasource.guard').GitSyncDataSourceEditGuard;
let WorkspaceBranch: unknown;
let DataSourceVersion: unknown;
jest.isolateModules(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ({ GitSyncDataSourceEditGuard } = require('@modules/data-sources/guards/git-sync-datasource.guard'));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ({ WorkspaceBranch } = require('@entities/workspace_branch.entity'));
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ({ DataSourceVersion } = require('@entities/data_source_version.entity'));
});

const ORG = 'org-1';
const DS = 'ds-1';
const DEFAULT_BRANCH = 'branch-default';

function makeContext() {
  const request = { user: { organizationId: ORG }, params: { id: DS }, query: {}, body: {} };
  return { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
}

describe('GitSyncDataSourceEditGuard | default-branch lock when branch_id is omitted', () => {
  beforeEach(() => jest.clearAllMocks());

  it('checks the default-branch version (synced), not an arbitrary feature-branch version', async () => {
    mockManager.findOne.mockImplementation((entity: any, opts: any) => {
      if (entity === WorkspaceBranch) return Promise.resolve({ id: DEFAULT_BRANCH });
      if (entity === DataSourceVersion) {
        // The fix must scope by the resolved default branch; an unscoped read would return the
        // unsynced feature version and bypass the lock.
        if (opts?.where?.branchId === DEFAULT_BRANCH) {
          return Promise.resolve({ id: 'dsv-default', branchId: DEFAULT_BRANCH, isSynced: true });
        }
        return Promise.resolve({ id: 'dsv-feature', branchId: 'branch-feature', isSynced: false });
      }
      return Promise.resolve(null);
    });

    // Git sync on; the data source is not a global one (none is found), so branch_id is not required.
    const guard = new GitSyncDataSourceEditGuard(
      { getDetails: jest.fn().mockResolvedValue({ isEnabled: true }) } as any,
      {} as any
    );
    await guard.canActivate(makeContext());

    expect(assertGitSyncEditAllowedForOrg).toHaveBeenCalledWith(
      expect.anything(),
      ORG,
      expect.objectContaining({ branchId: DEFAULT_BRANCH, isSynced: true }),
      'data source'
    );
  });
});
