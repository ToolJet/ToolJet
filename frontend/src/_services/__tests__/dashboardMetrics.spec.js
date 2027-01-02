import { flush, recordDashboardReady, teardownFrontendMetrics } from '../frontend-metrics.service';

jest.mock('@/_helpers/auth-header', () => ({ authHeader: () => ({}) }));
jest.mock('@/_services', () => ({
  authenticationService: { currentSessionValue: { current_organization_id: 'private' } },
}));

const original = window.public_config;
afterEach(() => {
  teardownFrontendMetrics();
  window.public_config = original;
  jest.restoreAllMocks();
});

test('disabled samples are discarded and enabled visits share the existing flush', () => {
  const send = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true });
  window.public_config = { ENABLE_OTEL_FRONTEND: 'false' };
  recordDashboardReady('front-end', 'search', 'waited', 90);
  window.public_config.ENABLE_OTEL_FRONTEND = 'true';
  recordDashboardReady('module', 'root', 'cached', 1);
  recordDashboardReady('module', 'root', 'cached', 2);
  recordDashboardReady('module', 'root', 'cached', NaN);
  expect(send).not.toHaveBeenCalled();
  flush();
  expect(send).toHaveBeenCalledTimes(1);
  const [url, options] = send.mock.calls[0];
  expect(url).toMatch(/\/otel\/frontend-metrics$/);
  expect(JSON.parse(options.body).events).toEqual(
    [1, 2].map((value) => ({
      type: 'dashboard_ready',
      attrs: { resource: 'module', mode: 'root', source: 'cached' },
      value,
      firstSeen: expect.any(Number),
    }))
  );
});
