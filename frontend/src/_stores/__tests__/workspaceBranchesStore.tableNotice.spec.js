// What a push or pull says about ToolJet Database tables is kept until the user closes it.
import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { useWorkspaceBranchesStore as store } from '@/_stores/workspaceBranchesStore';
import { gitSyncService } from '@/_services/git_sync.service';
import { workspaceBranchesService } from '@/_services/workspace_branches.service';
import { authenticationService } from '@/_services/authentication.service';

const KEY = 'git_tables_notice';
const MAIN = { id: 'b0', name: 'main' };
const FEATURE = { id: 'b1', name: 'feature' };
const missing = (id, reason = 'in_git') => ({ id, name: id, reason, usedBy: [] });
const left = (id) => ({ coRelationId: id, name: id, reason: 'not_updated', message: 'Changed here' });

const notice = () => store.getState().tableNotice;
const kept = () => JSON.parse(sessionStorage.getItem(KEY));
const serve = (path, body) => server.use(http.post(path, () => HttpResponse.json(body)));
const onBranch = (branch) => store.setState({ activeBranchId: branch.id, currentBranch: branch });
const push = (sourceBranch) => gitSyncService.gitPush({ sourceBranch }, 'app-1', 'v1');

beforeEach(() => {
  sessionStorage.clear();
  jest
    .spyOn(authenticationService, 'currentSessionValue', 'get')
    .mockReturnValue({ current_organization_id: 'org-1', current_user: { id: 'user-1' } });
  store.setState({ tableNotice: null, branches: [MAIN, FEATURE] });
  onBranch(MAIN);
});

describe('tables notice', () => {
  it('should keep the missing tables of a push, for the branch it went to', async () => {
    serve('*/app-git/gitpush/app-1/v1', { tables: [], missingTables: [missing('orders')] });

    await push('feature');

    const expected = { organizationId: 'org-1', branchName: 'feature', missingTables: [missing('orders')] };
    expect(notice()).toMatchObject(expected);
    expect(kept()).toMatchObject(expected);
  });

  it.each([
    ['an app pull', '*/workspace-branches/pull-app', () => workspaceBranchesService.pullApp('app-1', 'b0')],
    ['a module pull', '*/workspace-branches/pull-module', () => workspaceBranchesService.pullModule('m1')],
    ['an import', '*/app-git/gitpull/app', () => gitSyncService.importGitApp({ gitBranchName: 'main' })],
    ['a confirmed pull', '*/app-git/gitpull/app/app-1', () => gitSyncService.confirmPullChanges({}, 'app-1')],
  ])('should keep what %s left alone', async (_, path, call) => {
    serve(path, { success: true, tableReport: [left('orders')] });

    await expect(call()).resolves.toMatchObject({ success: true });

    expect(notice()).toMatchObject({ branchName: 'main', tableReport: [left('orders')] });
  });

  it.each([
    ['an older server', { success: true }],
    ['nothing to say', { tables: ['a'], missingTables: [], tableReport: [], broughtTables: true }],
  ])('should keep nothing for %s', async (_, body) => {
    serve('*/app-git/gitpush/app-1/v1', body);

    await push('main');

    expect(notice()).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('should merge the lists of several calls', async () => {
    serve('*/app-git/gitpush/app-1/v1', { missingTables: [missing('a'), missing('b')] });
    await push('main');
    serve('*/app-git/gitpush/app-1/v1', { missingTables: [missing('b'), missing('c')] });
    await push('main');
    serve('*/workspace-branches/pull-app', { tableReport: [left('d')] });
    await workspaceBranchesService.pullApp('app-1', 'b0');

    expect(notice().missingTables.map((table) => table.id)).toEqual(['a', 'b', 'c']);
    expect(notice().tableReport).toEqual([left('d')]);
  });

  it('should drop one list at a time', async () => {
    serve('*/app-git/gitpush/app-1/v1', { missingTables: [missing('a')], tableReport: [left('d')] });
    await push('main');

    store.getState().actions.dismissTableNotice('missingTables');
    expect(kept()).toMatchObject({ missingTables: [], tableReport: [left('d')] });

    store.getState().actions.dismissTableNotice('tableReport');
    expect(notice()).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('should survive a reload, and not come back once closed', () => {
    const saved = {
      organizationId: 'org-1',
      userId: 'user-1',
      branchName: 'main',
      missingTables: [missing('a')],
      tableReport: [],
    };
    sessionStorage.setItem(KEY, JSON.stringify(saved));
    const reload = () => {
      let fresh;
      jest.isolateModules(() => {
        fresh = require('@/_stores/workspaceBranchesStore').useWorkspaceBranchesStore;
      });
      return fresh.getState();
    };

    const first = reload();
    expect(first.tableNotice).toEqual(saved);
    first.actions.dismissTableNotice('missingTables');
    expect(reload().tableNotice).toBeNull();
  });

  it('should stay while the push moves to its branch, and go when the branch changes again', async () => {
    serve('*/app-git/gitpush/app-1/v1', { missingTables: [missing('a')] });
    await push('feature');

    onBranch(FEATURE);
    expect(notice()).not.toBeNull();

    onBranch(MAIN);
    expect(notice()).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('should go when the workspace changed', () => {
    store.setState({
      tableNotice: { organizationId: 'org-2', branchName: 'main', missingTables: [missing('a')], tableReport: [] },
      activeBranchId: null,
      currentBranch: null,
    });

    onBranch(MAIN);

    expect(notice()).toBeNull();
  });

  it.each(['setItem', 'removeItem'])('should not fail the call when %s throws', async (method) => {
    jest.spyOn(Storage.prototype, method).mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    serve('*/app-git/gitpush/app-1/v1', { missingTables: [missing('a')] });

    await expect(push('main')).resolves.toEqual({ missingTables: [missing('a')] });
    expect(notice().missingTables).toEqual([missing('a')]);

    expect(() => store.getState().actions.dismissTableNotice('missingTables')).not.toThrow();
    expect(notice()).toBeNull();
    jest.restoreAllMocks();
  });

  it('should go for another user', async () => {
    serve('*/app-git/gitpush/app-1/v1', { missingTables: [missing('a')] });
    await push('main');
    expect(kept().userId).toBe('user-1');

    jest
      .spyOn(authenticationService, 'currentSessionValue', 'get')
      .mockReturnValue({ current_organization_id: 'org-1', current_user: { id: 'user-2' } });
    onBranch(FEATURE);
    onBranch(MAIN);

    expect(notice()).toBeNull();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it("should not merge another user's lists into a new notice", async () => {
    store.setState({
      tableNotice: {
        organizationId: 'org-1',
        userId: 'user-2',
        branchName: 'main',
        missingTables: [missing('theirs')],
        tableReport: [],
      },
    });
    serve('*/app-git/gitpush/app-1/v1', { missingTables: [missing('mine')] });

    await push('main');

    expect(notice().missingTables).toEqual([missing('mine')]);
  });

  it('should outlive a store reset, which a reload goes through', async () => {
    serve('*/app-git/gitpush/app-1/v1', { missingTables: [missing('a')] });
    await push('main');

    store.getState().actions.reset();
    onBranch(MAIN);

    expect(notice()).not.toBeNull();
  });
});
