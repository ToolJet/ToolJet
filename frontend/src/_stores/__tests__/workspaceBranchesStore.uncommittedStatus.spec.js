// The dashboard's git status tag is one value for the whole branch, read from the server, so every
// dashboard page (Apps, Modules, Workflows, Data sources) shows the same tag.
import '@/test/setupMsw';
import { http, HttpResponse, delay } from 'msw';
import { server } from '@/test/msw/server';
import { useWorkspaceBranchesStore as store } from '@/_stores/workspaceBranchesStore';
import { commitFromBranch } from '@/_helpers/gitCommitInfo';
import { authenticationService } from '@/_services/authentication.service';

const MAIN = { id: 'branch-main', name: 'main', is_default: true };
const FEATURE = { id: 'branch-feature', name: 'feat-branch-1', is_default: false };

function serveStatus(byBranch, { delayFor } = {}) {
  server.use(
    http.get('*/workspace-branches/:id/uncommitted-status', async ({ params }) => {
      if (params.id === delayFor) await delay(50);
      return HttpResponse.json({ has_uncommitted_changes: !!byBranch[params.id] });
    })
  );
}

describe('workspace branch uncommitted status', () => {
  beforeEach(() => {
    store.getState().actions.reset();
    store.setState({ branches: [MAIN, FEATURE], activeBranchId: FEATURE.id, currentBranch: FEATURE });
  });

  it('should take the active branch status from the server', async () => {
    serveStatus({ [FEATURE.id]: true });
    await store.getState().actions.refreshUncommittedStatus();
    expect(store.getState().branchHasUncommittedChanges).toBe(true);
  });

  it('should drop a response for a branch the user has switched away from', async () => {
    serveStatus({ [FEATURE.id]: true, [MAIN.id]: false }, { delayFor: FEATURE.id });
    const stale = store.getState().actions.refreshUncommittedStatus();
    await store.getState().actions.switchBranch(MAIN.id);
    await stale;
    expect(store.getState().branchHasUncommittedChanges).toBe(false);
  });

  it('should clear the old branch status on switch', async () => {
    store.setState({ branchHasUncommittedChanges: true });
    await store.getState().actions.switchBranch(MAIN.id);
    expect(store.getState().branchHasUncommittedChanges).toBe(false);
  });

  it('should keep the last known status when the request fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    store.setState({ branchHasUncommittedChanges: true });
    server.use(http.get('*/workspace-branches/:id/uncommitted-status', () => HttpResponse.json({}, { status: 500 })));
    await store.getState().actions.refreshUncommittedStatus();
    expect(store.getState().branchHasUncommittedChanges).toBe(true);
  });

  it('should re-read the status after a push, whatever was pushed', async () => {
    store.setState({ branchHasUncommittedChanges: true });
    server.use(http.post('*/workspace-branches/push', () => HttpResponse.json({ success: true })));
    // Data sources pushed, but an app on the branch is still uncommitted.
    serveStatus({ [FEATURE.id]: true });
    await store.getState().actions.pushWorkspace('msg', undefined, {}, 'datasource');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.getState().branchHasUncommittedChanges).toBe(true);

    serveStatus({ [FEATURE.id]: false });
    await store.getState().actions.pushWorkspace('msg');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.getState().branchHasUncommittedChanges).toBe(false);
  });

  describe('workspace pull commit', () => {
    const PUSHED = { sha: 'b'.repeat(40), message: 'push app-1', at: '2026-12-09T06:00:00.000Z' };
    const withOldCommit = {
      ...FEATURE,
      workspace_pull_commit_sha: 'a'.repeat(40),
      workspace_pull_commit_message: 'old',
    };

    beforeEach(() => {
      store.setState({ branches: [MAIN, withOldCommit], currentBranch: withOldCommit });
    });

    const serveCommit = (workspacePullCommit) =>
      server.use(
        http.get('*/workspace-branches/:id/uncommitted-status', () =>
          HttpResponse.json({ has_uncommitted_changes: false, workspace_pull_commit: workspacePullCommit })
        )
      );

    it('should name the commit the server reports, so the dashboard follows a push without a pull', async () => {
      serveCommit(PUSHED);
      await store.getState().actions.refreshUncommittedStatus();
      expect(commitFromBranch(store.getState().currentBranch)).toEqual(PUSHED);
      expect(commitFromBranch(store.getState().branches.find((b) => b.id === FEATURE.id))).toEqual(PUSHED);
      expect(store.getState().branches.find((b) => b.id === MAIN.id)).toEqual(MAIN);
    });

    it('should clear it when the server has none, and keep it when an older server sends no field', async () => {
      server.use(
        http.get('*/workspace-branches/:id/uncommitted-status', () =>
          HttpResponse.json({ has_uncommitted_changes: false })
        )
      );
      await store.getState().actions.refreshUncommittedStatus();
      expect(commitFromBranch(store.getState().currentBranch)?.sha).toBe('a'.repeat(40));

      serveCommit(null);
      await store.getState().actions.refreshUncommittedStatus();
      expect(commitFromBranch(store.getState().currentBranch)).toBeNull();
    });
  });
});

describe('deleting a workspace branch', () => {
  const keys = (branchId) => [`tjdb-open-tabs:org-1:${branchId}`, `tjdb-views:org-1:${branchId}`];

  beforeEach(() => {
    jest
      .spyOn(authenticationService, 'currentSessionValue', 'get')
      .mockReturnValue({ current_organization_id: 'org-1' });
    [...keys(FEATURE.id), ...keys(MAIN.id)].forEach((key) => localStorage.setItem(key, '{}'));
    server.use(http.delete('*/workspace-branches/:id', () => HttpResponse.json({})));
  });
  afterEach(() => {
    jest.restoreAllMocks();
    localStorage.clear();
  });

  it.each(['deleteWorkspaceBranch', 'deleteBranch'])(
    'should drop its saved table tabs and views (%s)',
    async (name) => {
      server.use(http.get('*/workspace-branches', () => HttpResponse.json({ branches: [MAIN] })));
      await store.getState().actions[name](FEATURE.id);

      keys(FEATURE.id).forEach((key) => expect(localStorage.getItem(key)).toBeNull());
      keys(MAIN.id).forEach((key) => expect(localStorage.getItem(key)).toBe('{}'));
    }
  );
});
