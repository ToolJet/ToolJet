/**
 * TJDB schema routes are locked by git sync the way apps and data sources are:
 *  - create table: blocked on the default branch in multi-branch mode
 *  - edit/drop/column/FK/raw-SQL/revert: blocked on the default branch when the development relation is synced
 *  - licence lock blocks both everywhere
 * The branch is `request.user.branchId` (the JWT strategy resolves `?branch_id=` else the default branch).
 */
import { ForbiddenException } from '@nestjs/common';
import {
  TjdbSchemaCreateGuard,
  TjdbSchemaEditGuard,
} from '../../../../src/modules/tooljet-db/guards/tjdb-schema-edit.guard';

const DEFAULT_BRANCH = 'branch-main';
const FEATURE_BRANCH = 'branch-feat';

const makeCtx = (request: any): any => ({ switchToHttp: () => ({ getRequest: () => request }) });

const makeUtil = (overrides: Partial<{ locked: boolean; enabled: boolean; multi: boolean }> = {}) => {
  const { locked = false, enabled = true, multi = true } = overrides;
  return {
    isGitEditLocked: jest.fn().mockResolvedValue(locked),
    getDetails: jest.fn().mockResolvedValue({
      isEnabled: enabled,
      isMultiBranchingEnabled: multi,
      options: { defaultBranch: { id: DEFAULT_BRANCH } },
    }),
  };
};

const makeManager = (rows: Array<{ is_synced: boolean }>) => ({ query: jest.fn().mockResolvedValue(rows) });

const req = (branchId: string | undefined, params: Record<string, string> = {}) => ({
  user: { organizationId: 'org-1', branchId },
  params,
});

describe('TjdbSchemaCreateGuard', () => {
  it('blocks create table on the default branch in multi-branch mode', async () => {
    const guard = new TjdbSchemaCreateGuard(makeUtil() as any);
    await expect(guard.canActivate(makeCtx(req(DEFAULT_BRANCH)))).rejects.toThrow(
      'A table cannot be created on the default branch. Switch to a feature branch to make changes.'
    );
  });

  it('allows create table on a feature branch', async () => {
    const guard = new TjdbSchemaCreateGuard(makeUtil() as any);
    await expect(guard.canActivate(makeCtx(req(FEATURE_BRANCH)))).resolves.toBe(true);
  });

  it('allows create table on the default branch in single-branch mode', async () => {
    const guard = new TjdbSchemaCreateGuard(makeUtil({ multi: false }) as any);
    await expect(guard.canActivate(makeCtx(req(DEFAULT_BRANCH)))).resolves.toBe(true);
  });

  it('allows create table when git sync is off', async () => {
    const guard = new TjdbSchemaCreateGuard(makeUtil({ enabled: false }) as any);
    await expect(guard.canActivate(makeCtx(req(DEFAULT_BRANCH)))).resolves.toBe(true);
  });

  it('blocks create table when git is configured but the licence lapsed', async () => {
    const guard = new TjdbSchemaCreateGuard(makeUtil({ locked: true }) as any);
    await expect(guard.canActivate(makeCtx(req(FEATURE_BRANCH)))).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('TjdbSchemaEditGuard', () => {
  it('blocks editing a synced table on the default branch in multi-branch mode', async () => {
    const guard = new TjdbSchemaEditGuard(makeUtil() as any, makeManager([{ is_synced: true }]) as any);
    await expect(guard.canActivate(makeCtx(req(DEFAULT_BRANCH, { tableName: 'orders' })))).rejects.toThrow(
      'This table is synced with git on the default branch. Create a feature branch to make changes.'
    );
  });

  it('allows editing an unsynced table on the default branch', async () => {
    const guard = new TjdbSchemaEditGuard(makeUtil() as any, makeManager([{ is_synced: false }]) as any);
    await expect(guard.canActivate(makeCtx(req(DEFAULT_BRANCH, { tableName: 'orders' })))).resolves.toBe(true);
  });

  it('allows editing a synced table on a feature branch', async () => {
    const guard = new TjdbSchemaEditGuard(makeUtil() as any, makeManager([{ is_synced: true }]) as any);
    await expect(guard.canActivate(makeCtx(req(FEATURE_BRANCH, { tableName: 'orders' })))).resolves.toBe(true);
  });

  it('allows editing a synced table in single-branch mode', async () => {
    const guard = new TjdbSchemaEditGuard(makeUtil({ multi: false }) as any, makeManager([{ is_synced: true }]) as any);
    await expect(guard.canActivate(makeCtx(req(DEFAULT_BRANCH, { tableName: 'orders' })))).resolves.toBe(true);
  });

  it('treats a table with no development relation as unsynced and lets the controller answer 404', async () => {
    const guard = new TjdbSchemaEditGuard(makeUtil() as any, makeManager([]) as any);
    await expect(guard.canActivate(makeCtx(req(DEFAULT_BRANCH, { tableName: 'ghost' })))).resolves.toBe(true);
  });

  it('blocks every edit when the git licence lapsed, even for an unsynced table or a feature branch', async () => {
    const manager = makeManager([{ is_synced: false }]);
    const guard = new TjdbSchemaEditGuard(makeUtil({ locked: true }) as any, manager as any);
    await expect(guard.canActivate(makeCtx(req(FEATURE_BRANCH, { tableName: 'orders' })))).rejects.toThrow(
      'Your plan has expired. Turn off git sync to continue.'
    );
  });

  it('looks the table up by :tableName, scoped to the user workspace, branch and the development environment', async () => {
    const manager = makeManager([{ is_synced: false }]);
    const guard = new TjdbSchemaEditGuard(makeUtil() as any, manager as any);
    await guard.canActivate(makeCtx(req(DEFAULT_BRANCH, { tableName: 'orders' })));
    const [sql, params] = manager.query.mock.calls[0];
    expect(sql).toMatch(/COALESCE\(r\.table_name, it\.table_name\) = \$2/);
    expect(sql).toMatch(/dropped_at IS NULL/);
    expect(sql).toMatch(/priority = 1/);
    expect(params).toEqual(['org-1', 'orders', DEFAULT_BRANCH]);
  });

  it('looks the table up by :tableId for migration and revert routes', async () => {
    const manager = makeManager([{ is_synced: false }]);
    const guard = new TjdbSchemaEditGuard(makeUtil() as any, manager as any);
    await guard.canActivate(makeCtx(req(DEFAULT_BRANCH, { tableId: 'tbl-1' })));
    const [sql, params] = manager.query.mock.calls[0];
    expect(sql).toMatch(/it\.id = \$2/);
    expect(params).toEqual(['org-1', 'tbl-1', DEFAULT_BRANCH]);
  });

  it('is a no-op without an organization', async () => {
    const util = makeUtil();
    const guard = new TjdbSchemaEditGuard(util as any, makeManager([]) as any);
    await expect(guard.canActivate(makeCtx({ user: {}, params: {} }))).resolves.toBe(true);
    expect(util.isGitEditLocked).not.toHaveBeenCalled();
  });
});
