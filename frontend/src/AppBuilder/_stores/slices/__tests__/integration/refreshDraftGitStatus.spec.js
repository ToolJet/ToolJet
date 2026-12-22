/**
 * Writes outside the editor's save cycle (query folders, app name, slug) call refreshDraftGitStatus
 * so the header's "Uncommitted changes" tag re-reads the flag the server just set.
 *
 * Runs against the REAL composed store; only HTTP is faked.
 */
import useStore from '@/AppBuilder/_stores/store';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';

const requestedApps = [];
const server = setupServer(
  http.get('*/app-environments/:environmentId/versions', ({ request }) => {
    requestedApps.push(new URL(request.url).searchParams.get('app_id'));
    return HttpResponse.json({
      appVersions: [{ id: 'draft-1', status: 'DRAFT', versionType: 'branch', hasUncommittedChanges: true }],
    });
  })
);
beforeAll(() => server.listen({ onUnhandledRequest: 'bypass' }));
afterAll(() => server.close());

const openApp = (appId) =>
  useStore.setState((state) => {
    state.environments = [{ id: 'env-dev', name: 'development' }];
    state.appStore.modules.canvas.app.appId = appId;
    state.developmentVersions = [
      { id: 'draft-1', status: 'DRAFT', versionType: 'branch', hasUncommittedChanges: false },
    ];
  });

describe('refreshDraftGitStatus', () => {
  beforeEach(() => {
    requestedApps.length = 0;
  });

  it("re-reads the open app's versions, so the draft shows the uncommitted flag", async () => {
    openApp('app-1');
    await useStore.getState().refreshDraftGitStatus();
    expect(requestedApps).toEqual(['app-1']);
    expect(useStore.getState().developmentVersions).toEqual([
      expect.objectContaining({ id: 'draft-1', hasUncommittedChanges: true }),
    ]);
  });

  it('does nothing when no app is open', async () => {
    openApp(undefined);
    await useStore.getState().refreshDraftGitStatus();
    expect(requestedApps).toEqual([]);
  });
});
