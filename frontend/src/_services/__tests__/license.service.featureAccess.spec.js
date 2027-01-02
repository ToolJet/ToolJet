/**
 * @jest-environment node
 */

jest.mock('config', () => ({ apiUrl: 'http://localhost:3000' }), { virtual: true });
jest.mock('@/_helpers', () => ({
  authHeader: (_multipart, workspaceId) => ({ 'tj-workspace-id': workspaceId ?? 'ws-1' }),
  handleResponse: (res) => Promise.resolve(res.body),
}));
jest.mock('@/_helpers/utils', () => ({ getWorkspaceId: () => 'ws-1' }));

global.fetch = jest.fn(() => Promise.resolve({ ok: true, body: { modulesEnabled: true } }));

const { licenseService } = require('../license.service');
const { queryClient } = require('@/_helpers/queryClient');

beforeEach(() => {
  fetch.mockClear();
  queryClient.clear();
});

describe('licenseService.getFeatureAccess', () => {
  test('shares one request between concurrent and repeat callers', async () => {
    const [a, b] = await Promise.all([licenseService.getFeatureAccess(), licenseService.getFeatureAccess()]);
    await licenseService.getFeatureAccess();
    expect(a).toEqual({ modulesEnabled: true });
    expect(b).toBe(a);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test('asks for the given workspace and keeps its answer apart', async () => {
    await licenseService.getFeatureAccess();
    await licenseService.getFeatureAccess({ workspaceId: 'ws-2' });
    await licenseService.getFeatureAccess({ workspaceId: 'ws-1' });
    expect(fetch.mock.calls.map(([, options]) => options.headers['tj-workspace-id'])).toEqual(['ws-1', 'ws-2']);
  });

  test('asks again after a license update', async () => {
    await licenseService.getFeatureAccess();
    await licenseService.update({ key: 'k' });
    await licenseService.getFeatureAccess();
    expect(fetch.mock.calls.filter(([url]) => url.endsWith('/license/access'))).toHaveLength(2);
  });

  test('does not cache a failed request', async () => {
    fetch.mockImplementationOnce(() => Promise.reject(new Error('down')));
    await expect(licenseService.getFeatureAccess()).rejects.toThrow('down');
    await expect(licenseService.getFeatureAccess()).resolves.toEqual({ modulesEnabled: true });
  });
});
