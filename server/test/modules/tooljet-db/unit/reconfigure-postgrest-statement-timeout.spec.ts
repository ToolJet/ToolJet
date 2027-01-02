/** @group database */
import { EntityManager } from 'typeorm';
import {
  reconfigurePostgrest,
  reconfigurePostgrestWithoutSchemaSync,
  resolveStatementTimeoutMs,
} from '@modules/tooljet-db/helper';

type Reconfigure = typeof reconfigurePostgrest;

const helpers: Array<[string, Reconfigure]> = [
  ['reconfigurePostgrest', reconfigurePostgrest],
  ['reconfigurePostgrestWithoutSchemaSync', reconfigurePostgrestWithoutSchemaSync],
];

async function emittedAlterRole(reconfigure: Reconfigure, statementTimeoutMs: number): Promise<string> {
  const queryRunnerQuery = jest.fn().mockResolvedValue([{ '?column?': 1 }]);
  const manager = {
    query: jest.fn().mockResolvedValue([]),
    transaction: jest.fn(async (cb: (m: unknown) => Promise<void>) => cb({ queryRunner: { query: queryRunnerQuery } })),
  } as unknown as EntityManager;

  await reconfigure(manager, { user: 'tjdb_user', enableAggregates: true, statementTimeoutMs });

  const sql = queryRunnerQuery.mock.calls.map(([q]) => q as string).find((q) => q.includes('ALTER ROLE'));
  if (!sql) throw new Error('ALTER ROLE was not emitted');
  return sql;
}

describe.each(helpers)('%s | role statement_timeout', (_name, reconfigure) => {
  it('should write the timeout as a bare integer of milliseconds, with no unit or quotes', async () => {
    const sql = await emittedAlterRole(reconfigure, 60000);

    expect(sql).toBe('ALTER ROLE "tjdb_user" SET statement_timeout TO 60000');
  });

  it('should write a whole number when the configured value is not a multiple of 1000', async () => {
    const sql = await emittedAlterRole(reconfigure, 57000.5);

    expect(sql).toMatch(/SET statement_timeout TO \d+$/);
    expect(sql).toBe('ALTER ROLE "tjdb_user" SET statement_timeout TO 57000');
  });
});

describe('resolveStatementTimeoutMs | TOOLJET_DB_STATEMENT_TIMEOUT', () => {
  it.each([
    ['60000', 60000],
    ['57', 57],
    ['57000.5', 57000],
    [60000, 60000],
  ])('should keep %p as whole milliseconds, never converting to seconds', (raw, expected) => {
    expect(resolveStatementTimeoutMs(raw)).toBe(expected);
  });

  it.each([[undefined], [''], ['abc']])('should fall back to 60000 ms for %p', (raw) => {
    expect(resolveStatementTimeoutMs(raw)).toBe(60000);
  });
});
