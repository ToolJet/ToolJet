import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import config from 'config';
import useStore from '@/AppBuilder/_stores/store';
import { queryClient } from '@/_helpers/queryClient';

const accessUrl = `${config.apiUrl}/license/access`;
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};
const setWorkspace = (organizationId) =>
  useStore.setState((s) => ({
    appStore: {
      ...s.appStore,
      modules: {
        ...s.appStore.modules,
        canvas: { ...s.appStore.modules.canvas, app: { ...s.appStore.modules.canvas?.app, organizationId } },
      },
    },
  }));

describe('licenseSlice.updateFeatureAccess', () => {
  // getFeatureAccess caches for 30s; drop it wherever a test needs a real request.
  beforeEach(() => {
    queryClient.clear();
    setWorkspace('workspace-a');
    useStore.setState({ license: {}, isLicenseFetched: false, licenseAccessRequestId: 0 });
  });

  it('refetching for the same workspace keeps the previous licence until the response arrives', async () => {
    server.use(http.get(accessUrl, () => HttpResponse.json({ queryLibraryEnabled: true })));
    await useStore.getState().updateFeatureAccess();

    const gate = deferred();
    server.use(
      http.get(accessUrl, async () => {
        await gate.promise;
        return HttpResponse.json({ queryLibraryEnabled: true, extra: 1 });
      })
    );
    queryClient.clear();
    const refetch = useStore.getState().updateFeatureAccess();
    expect(useStore.getState().license).toEqual({ featureAccess: { queryLibraryEnabled: true } });
    gate.resolve();
    await refetch;
    expect(useStore.getState().license.featureAccess).toEqual({ queryLibraryEnabled: true, extra: 1 });
  });

  it('a failed refetch keeps the previous licence and still marks it fetched', async () => {
    server.use(http.get(accessUrl, () => HttpResponse.json({ queryLibraryEnabled: true })));
    await useStore.getState().updateFeatureAccess();
    server.use(http.get(accessUrl, () => HttpResponse.error()));
    queryClient.clear();
    await useStore.getState().updateFeatureAccess();

    expect(useStore.getState().license).toEqual({ featureAccess: { queryLibraryEnabled: true } });
    expect(useStore.getState().isLicenseFetched).toBe(true);
  });

  it("switching workspace clears the previous workspace's licence while the new one loads", async () => {
    server.use(http.get(accessUrl, () => HttpResponse.json({ queryLibraryEnabled: true })));
    await useStore.getState().updateFeatureAccess();

    setWorkspace('workspace-b');
    const gate = deferred();
    server.use(
      http.get(accessUrl, async () => {
        await gate.promise;
        return HttpResponse.json({ queryLibraryEnabled: false });
      })
    );
    const pending = useStore.getState().updateFeatureAccess();
    expect(useStore.getState().license).toEqual({});
    expect(useStore.getState().isLicenseFetched).toBe(false);
    gate.resolve();
    await pending;
    expect(useStore.getState().license.featureAccess).toEqual({ queryLibraryEnabled: false });
  });

  it('a dropped stale response still marks the licence fetched', async () => {
    const started = deferred();
    const gate = deferred();
    server.use(
      http.get(accessUrl, async () => {
        started.resolve();
        await gate.promise;
        return HttpResponse.json({ queryLibraryEnabled: true });
      })
    );
    const pending = useStore.getState().updateFeatureAccess();
    await started.promise;
    setWorkspace('workspace-b'); // the app load moved to another workspace while the request was in flight
    gate.resolve();
    await pending;

    expect(useStore.getState().license).toEqual({});
    expect(useStore.getState().isLicenseFetched).toBe(true);
  });

  it('a dropped response keeps the licence unfetched while a newer request is still loading', async () => {
    const started = deferred();
    const gate1 = deferred();
    const gate2 = deferred();
    server.use(
      http.get(accessUrl, async ({ request }) => {
        if (request.headers.get('tj-workspace-id') === 'workspace-a') {
          started.resolve();
          await gate1.promise;
          return HttpResponse.json({ queryLibraryEnabled: true });
        }
        await gate2.promise;
        return HttpResponse.json({ queryLibraryEnabled: false });
      })
    );
    const req1 = useStore.getState().updateFeatureAccess();
    await started.promise;
    setWorkspace('workspace-b');
    const req2 = useStore.getState().updateFeatureAccess();
    gate1.resolve();
    await req1;

    expect(useStore.getState().license).toEqual({});
    expect(useStore.getState().isLicenseFetched).toBe(false);
    gate2.resolve();
    await req2;
    expect(useStore.getState().license.featureAccess).toEqual({ queryLibraryEnabled: false });
    expect(useStore.getState().isLicenseFetched).toBe(true);
  });
});
