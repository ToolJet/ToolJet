import {
  missingTablesFrom,
  missingTablesHelp,
  promoteErrorMessage,
  promoteTablesOneUp,
  promoteWithAppOneUp,
  tableCycles,
} from '../missingTables';

describe('promote blocked on tables the target environment does not have', () => {
  const blocked = {
    error: {
      error: 'Promote blocked - 2 tables not available in staging: vendors, activity. Promote the tables first.',
      code: 'TABLES_NOT_IN_TARGET_ENVIRONMENT',
      tables: [
        { id: 't-1', name: 'vendors' },
        { id: 't-2', name: 'activity' },
      ],
    },
  };

  it('reads the missing tables from the promote error', () => {
    expect(missingTablesFrom(blocked)).toEqual(blocked.error.tables);
  });

  it('is null for any other promote error', () => {
    expect(missingTablesFrom({ error: 'Something else' })).toBeNull();
    expect(missingTablesFrom({ error: { error: 'x', code: 'OTHER' } })).toBeNull();
    expect(missingTablesFrom(undefined)).toBeNull();
  });

  it('promotes each table from the source environment, in order', async () => {
    const promoteTable = jest.fn().mockResolvedValue({ data: {} });
    expect(await promoteTablesOneUp(promoteTable, 'org-1', blocked.error.tables, 'env-dev')).toBeNull();
    expect(promoteTable.mock.calls).toEqual([
      ['org-1', 't-1', 'env-dev'],
      ['org-1', 't-2', 'env-dev'],
    ]);
  });

  it('stops at the first table that fails and names it', async () => {
    const promoteTable = jest
      .fn()
      .mockResolvedValueOnce({ data: {} })
      .mockResolvedValueOnce({ error: { message: 'no access to staging' } });
    expect(await promoteTablesOneUp(promoteTable, 'org-1', blocked.error.tables, 'env-dev')).toEqual({
      name: 'activity',
      reason: 'no access to staging',
    });
  });
});

describe('promoteErrorMessage', () => {
  it('reads a string error, an { error, details } error, and falls back when there is neither', () => {
    expect(promoteErrorMessage({ error: 'Nope' }, 'fallback')).toEqual({ message: 'Nope', details: 'Nope' });
    expect(promoteErrorMessage({ error: { error: 'Blocked', details: 'vendors' } }, 'fallback')).toEqual({
      message: 'Blocked',
      details: 'vendors',
    });
    expect(promoteErrorMessage({}, 'fallback')).toEqual({ message: 'fallback', details: 'fallback' });
  });
});

describe('tableCycles', () => {
  it('groups the tables that reference each other, once per group', () => {
    const tables = [
      { id: 'x', name: 'x', cycle_with: [] },
      { id: 'a', name: 'a', cycle_with: ['b'] },
      { id: 'b', name: 'b', cycle_with: ['a'] },
      { id: 'c', name: 'c', cycle_with: ['d'] },
      { id: 'd', name: 'd', cycle_with: ['c'] },
    ];
    expect(tableCycles(tables)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('names a group in the order the tables were listed, not in id order', () => {
    const tables = [
      { id: 'zz', name: 'orders', cycle_with: ['aa'] },
      { id: 'aa', name: 'customers', cycle_with: ['zz'] },
    ];
    expect(tableCycles(tables)).toEqual([['orders', 'customers']]);
  });

  it('is empty when no table references another back, or the server sent no cycle information', () => {
    expect(
      tableCycles([
        { id: 'a', name: 'a', cycle_with: [] },
        { id: 'b', name: 'b' },
      ])
    ).toEqual([]);
    expect(tableCycles([])).toEqual([]);
  });

  it('names a table once when it is listed twice', () => {
    const a = { id: 't-1', name: 'a', cycle_with: ['t-2'] };
    const b = { id: 't-2', name: 'b', cycle_with: ['t-1'] };
    expect(tableCycles([a, b, a, b])).toEqual([['a', 'b']]);
  });
});

describe('missingTablesHelp', () => {
  it('says the app reads the tables when it queries every one of them', () => {
    expect(missingTablesHelp([{ name: 'A' }, { name: 'B', needed_by_app: true }])).toBe('The app reads them there.');
  });

  it('describes a table the app does not query as needed by other tables', () => {
    expect(
      missingTablesHelp([
        { name: 'B', needed_by_app: false },
        { name: 'A', needed_by_app: true },
      ])
    ).toBe('The app reads the rest there; B is needed by other tables.');
  });

  it('does not claim the app reads tables that are only parents', () => {
    expect(
      missingTablesHelp([
        { name: 'B', needed_by_app: false },
        { name: 'C', needed_by_app: false },
      ])
    ).toBe('B, C are needed by other tables.');
  });
});

describe('promoteWithAppOneUp', () => {
  const module = { id: 'm-1', name: 'billing', version_id: 'mv-1', tables: [{ id: 't-1', name: 'invoices' }] };

  it('promotes each module after its tables, then the app tables, a shared table once', async () => {
    const order = [];
    const deps = {
      promoteTable: jest.fn(async (_org, id) => order.push(`table:${id}`)),
      promoteVersion: jest.fn(async (id) => order.push(`module:${id}`)),
    };
    const failed = await promoteWithAppOneUp(
      deps,
      'org-1',
      {
        modules: [module],
        tables: [
          { id: 't-1', name: 'invoices' },
          { id: 't-2', name: 'orders' },
        ],
      },
      'env-dev'
    );
    expect(failed).toBeNull();
    expect(order).toEqual(['table:t-1', 'module:m-1', 'table:t-2']);
  });

  it('stops at a module that fails and names it', async () => {
    const deps = {
      promoteTable: jest.fn().mockResolvedValue({}),
      promoteVersion: jest.fn().mockRejectedValue({ error: 'Not allowed' }),
    };
    const failed = await promoteWithAppOneUp(
      deps,
      'org-1',
      { modules: [module], tables: [{ id: 't-2', name: 'orders' }] },
      'env-dev'
    );
    expect(failed).toEqual({ name: 'billing', reason: 'Not allowed' });
    expect(deps.promoteTable).not.toHaveBeenCalledWith('org-1', 't-2', 'env-dev');
  });
});
