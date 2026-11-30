import { missingTablesFrom, missingTablesHelp, promoteErrorMessage, promoteTablesOneUp } from '../missingTables';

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
