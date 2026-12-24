// Every ToolJet Database request carries the active git branch as `?branch_id=`, like apps and data sources.
const mockClient = { get: jest.fn(), post: jest.fn(), put: jest.fn(), patch: jest.fn(), delete: jest.fn() };
jest.mock('@/_helpers/http-client', () => jest.fn().mockImplementation(() => mockClient));

let mockBranchId = null;
jest.mock('@/_helpers/active-branch', () => ({
  appendBranchParam: (url) => (mockBranchId ? `${url}${url.includes('?') ? '&' : '?'}branch_id=${mockBranchId}` : url),
}));
jest.mock('@/TooljetDatabase/_stores/tjdbStore', () => ({ currentEnvironmentId: () => null }));
jest.mock('@/_helpers', () => ({ authHeader: () => ({ 'tj-workspace-id': 'org-1' }) }));

import { tooljetDatabaseService } from '../tooljetDatabase.service';

beforeEach(() => {
  jest.clearAllMocks();
  mockBranchId = 'branch-1';
  Object.values(mockClient).forEach((fn) => fn.mockResolvedValue({}));
});

describe('tooljetDatabaseService branch param', () => {
  test('should add branch_id to a GET with no query', async () => {
    await tooljetDatabaseService.findAll('org-1');

    expect(mockClient.get).toHaveBeenCalledWith('/tooljet-db/organizations/org-1/tables?branch_id=branch-1', undefined);
  });

  test('should append branch_id to a URL that already has a query', async () => {
    await tooljetDatabaseService.deleteTable('org-1', 'orders', 'drop orders');

    expect(mockClient.delete).toHaveBeenCalledWith(
      '/tooljet-db/organizations/org-1/table/orders?migration_name=drop%20orders&branch_id=branch-1',
      undefined,
      undefined
    );
  });

  test('should carry the branch on writes, keeping the body', async () => {
    await tooljetDatabaseService.createTable('org-1', 'orders', [{ column_name: 'id' }], []);

    const [url, body] = mockClient.post.mock.calls[0];
    expect(url).toBe('/tooljet-db/organizations/org-1/table?branch_id=branch-1');
    expect(body).toMatchObject({ table_name: 'orders' });
  });

  test('should export the rows of the active branch', async () => {
    const originalFetch = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({ ok: true, blob: async () => 'csv' });

    await tooljetDatabaseService.exportTableCsv('table-1', 'env-1');

    expect(global.fetch.mock.calls[0][0]).toMatch(
      /\/tooljet-db\/proxy\/table-1\?environment_id=env-1&branch_id=branch-1$/
    );
    global.fetch = originalFetch;
  });

  test('should leave the URL alone when there is no active branch', async () => {
    mockBranchId = null;

    await tooljetDatabaseService.findAll('org-1');

    expect(mockClient.get).toHaveBeenCalledWith('/tooljet-db/organizations/org-1/tables', undefined);
  });
});
