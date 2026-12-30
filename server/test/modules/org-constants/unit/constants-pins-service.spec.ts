const query = jest.fn();
jest.mock('@helpers/database.helper', () => ({
  dbTransactionWrap: (run: (manager: unknown) => unknown) => run({ query: (...args: unknown[]) => query(...args) }),
}));

import type { ConstantPinsService as ConstantPinsServiceType } from '@modules/organization-constants/pins.service';

const sqlOf = (query: jest.Mock) => query.mock.calls.map(([sql]) => String(sql));

/** @group platform */
describe('ConstantPinsService unpin', () => {
  let service: ConstantPinsServiceType;

  beforeEach(() => {
    query.mockReset();
    // Loaded after the mock: the global test setup may already have loaded the service with the real helper.
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { ConstantPinsService } = require('@modules/organization-constants/pins.service');
      service = new ConstantPinsService();
    });
  });

  it('should take the same per-user, per-type lock as pin and reorder before it deletes', async () => {
    query.mockResolvedValueOnce([{ type: 'Global' }]).mockResolvedValue([]);

    await service.unpin('user-1', 'org-1', 'constant-1');

    const sql = sqlOf(query);
    const lock = sql.findIndex((statement) => statement.includes('pg_advisory_xact_lock'));
    const remove = sql.findIndex((statement) => statement.includes('DELETE FROM pinned_items'));
    expect(lock).toBeGreaterThanOrEqual(0);
    expect(remove).toBeGreaterThan(lock);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('pg_advisory_xact_lock'), [
      'pinned_constants:user-1:Global',
    ]);
  });

  it('should do nothing for a constant that is not in the workspace', async () => {
    query.mockResolvedValueOnce([]);

    await service.unpin('user-1', 'org-1', 'constant-1');

    expect(sqlOf(query).some((statement) => statement.includes('DELETE'))).toBe(false);
  });
});
