import type { EntityManager } from 'typeorm';
import { findTablesByStoredName } from '@modules/tooljet-db/services/tooljet-db-promote.service';

// A migration stores its foreign key's parent by the name it had at the time; a rename since must not orphan it.
describe('findTablesByStoredName', () => {
  const table = (id: string, tableName: string) => ({ id, tableName, co_relation_id: `co-${id}` });

  type Rename = { internal_table_id: string; former_name: string };
  const managerWith = (current: unknown[], renames: Rename[], renamedTables: unknown[]) => {
    const find = jest.fn().mockResolvedValueOnce(current).mockResolvedValueOnce(renamedTables);
    const qb: Record<string, jest.Mock> = {};
    for (const method of ['innerJoin', 'select', 'addSelect', 'where', 'andWhere', 'orderBy', 'addOrderBy']) {
      qb[method] = jest.fn().mockReturnValue(qb);
    }
    qb.getRawMany = jest.fn().mockResolvedValue(renames);
    return {
      manager: { find, createQueryBuilder: jest.fn().mockReturnValue(qb) } as unknown as EntityManager,
      find,
      qb,
    };
  };

  it('resolves a name a table still carries without looking at rename history', async () => {
    const { manager, qb } = managerWith([table('b', 'B')], [], []);
    const result = await findTablesByStoredName('org', ['B'], manager);
    expect(result.get('B')?.id).toBe('b');
    expect(qb.getRawMany).not.toHaveBeenCalled();
  });

  it('resolves a name that was renamed away to the table that carries it now', async () => {
    const { manager } = managerWith([], [{ internal_table_id: 'b', former_name: 'B' }], [table('b', 'B_rn')]);
    const result = await findTablesByStoredName('org', ['B'], manager);
    expect(result.get('B')?.tableName).toBe('B_rn');
  });

  it('leaves a name with no table and no rename unresolved', async () => {
    const { manager } = managerWith([], [], []);
    expect((await findTablesByStoredName('org', ['ghost'], manager)).has('ghost')).toBe(false);
  });

  it('does not consult rename history when asked for current names only', async () => {
    const { manager, qb } = managerWith([], [], []);
    await findTablesByStoredName('org', ['B'], manager, { includeRenamed: false });
    expect(qb.getRawMany).not.toHaveBeenCalled();
  });
});
