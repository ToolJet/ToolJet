import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import config from 'config';
import { authenticationService } from '@/_services';
import { queryClient } from '@/_helpers/queryClient';
import { useLicenseStore } from '../licenseStore';

const accessUrl = `${config.apiUrl}/license/access`;
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};

describe('licenseStore.fetchFeatureAccess', () => {
  let original;
  const setWorkspace = (id) => authenticationService.updateCurrentSession({ ...original, current_organization_id: id });
  beforeEach(() => {
    queryClient.clear();
    original = authenticationService.currentSessionValue;
    useLicenseStore.setState({
      featureAccess: {},
      featuresLoaded: false,
      featureAccessWorkspaceId: null,
      featureAccessRequestId: 0,
    });
  });
  afterEach(() => authenticationService.updateCurrentSession(original));

  it('refetching the licence for the same workspace keeps the previous feature access visible', async () => {
    setWorkspace('workspace-a');
    server.use(http.get(accessUrl, () => HttpResponse.json({ queryLibraryEnabled: true })));
    await useLicenseStore.getState().actions.fetchFeatureAccess();

    const seen = [];
    const unsubscribe = useLicenseStore.subscribe((s) => seen.push({ ...s.featureAccess, loaded: s.featuresLoaded }));
    const gate = deferred();
    server.use(
      http.get(accessUrl, async () => {
        await gate.promise;
        return HttpResponse.json({ queryLibraryEnabled: true, extra: 1 });
      })
    );
    await queryClient.invalidateQueries(); // the answer is reused for 30s
    const refetch = useLicenseStore.getState().actions.fetchFeatureAccess();
    expect(useLicenseStore.getState()).toMatchObject({
      featureAccess: { queryLibraryEnabled: true },
      featuresLoaded: true,
    });
    gate.resolve();
    await refetch;
    unsubscribe();

    expect(seen.every((s) => s.queryLibraryEnabled === true && s.loaded === true)).toBe(true);
    expect(useLicenseStore.getState().featureAccess).toEqual({ queryLibraryEnabled: true, extra: 1 });
  });

  it("switching workspace clears the previous workspace's licence", async () => {
    setWorkspace('workspace-a');
    server.use(http.get(accessUrl, () => HttpResponse.json({ queryLibraryEnabled: true })));
    await useLicenseStore.getState().actions.fetchFeatureAccess();

    setWorkspace('workspace-b');
    const gate = deferred();
    server.use(
      http.get(accessUrl, async () => {
        await gate.promise;
        return HttpResponse.json({ queryLibraryEnabled: false });
      })
    );
    const pending = useLicenseStore.getState().actions.fetchFeatureAccess();
    expect(useLicenseStore.getState()).toMatchObject({
      featureAccess: {},
      featuresLoaded: false,
      featureAccessWorkspaceId: 'workspace-b',
    });
    gate.resolve();
    await pending;
    expect(useLicenseStore.getState().featureAccess).toEqual({ queryLibraryEnabled: false });
  });

  it('ignores a late response for a workspace that is no longer current', async () => {
    const started = deferred();
    const gateA = deferred();
    server.use(
      http.get(accessUrl, async ({ request }) => {
        if (request.headers.get('tj-workspace-id') === 'workspace-a') {
          started.resolve();
          await gateA.promise;
          return HttpResponse.json({ queryLibraryEnabled: true });
        }
        return HttpResponse.json({ queryLibraryEnabled: false });
      })
    );
    setWorkspace('workspace-a');
    const pendingA = useLicenseStore.getState().actions.fetchFeatureAccess();
    await started.promise;
    setWorkspace('workspace-b');
    await useLicenseStore.getState().actions.fetchFeatureAccess();
    gateA.resolve();
    await pendingA;

    expect(useLicenseStore.getState()).toMatchObject({
      featureAccess: { queryLibraryEnabled: false },
      featureAccessWorkspaceId: 'workspace-b',
    });
  });

  it('a failed fetch marks the licence loaded with no access', async () => {
    setWorkspace('workspace-a');
    server.use(http.get(accessUrl, () => HttpResponse.error()));
    await useLicenseStore.getState().actions.fetchFeatureAccess();
    expect(useLicenseStore.getState()).toMatchObject({ featureAccess: {}, featuresLoaded: true });
  });
});
