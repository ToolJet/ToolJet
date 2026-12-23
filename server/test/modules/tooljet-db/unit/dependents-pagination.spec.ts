import { EntityManager } from 'typeorm';
import { findTableDependents } from '@modules/tooljet-db/dependents';

/** @group database */
describe('findTableDependents pagination', () => {
  it('should count all matches and fetch only a page of app consumers in SQL', async () => {
    const query = jest.fn(async (sql: string, _params: unknown[]) => {
      if (sql.includes('AS unhydrated')) return [{ unhydrated: 0 }];
      return [{ items: [], total: 1000, may_use: 10 }];
    });
    const manager = { query } as unknown as EntityManager;
    const result = await findTableDependents(manager, manager, {
      scope: {
        organizationId: 'workspace',
        branchId: 'default',
        defaultBranchId: 'default',
        allBranches: true,
        checkReleased: true,
      },
      table: { id: 'table-id', tableName: 'orders' },
      types: ['app'],
      pagination: { page: 21, page_size: 50 },
    });

    expect(query).toHaveBeenCalledTimes(2);
    const [sql, params] = query.mock.calls.find(([sql]) => sql.includes('app_use AS'));
    expect(sql).toMatch(/COUNT\(\*\)::int/);
    expect(sql).toMatch(/LIMIT \$\d+ OFFSET \$\d+/);
    expect(params.slice(-2)).toEqual([50, 1000]);
    expect(result).toEqual({
      items: [],
      summary: { total: 1000, exact: 990, mayUse: 10, unhydrated: 0 },
    });
  });

  it('should merge foreign-key identities before paging and fetch details only for the returned table', async () => {
    const scope = {
      organizationId: 'workspace',
      branchId: 'default',
      defaultBranchId: 'default',
      allBranches: true,
      checkReleased: true,
    };
    const relationOwners = [
      { relation_id: 'parent', table_id: 'target', table_name: 'orders', on_default_branch: true },
      { relation_id: 'child-a', table_id: 'table-a', table_name: 'A', on_default_branch: true },
      { relation_id: 'child-b', table_id: 'table-b', table_name: 'B', on_default_branch: true },
      { relation_id: 'child-b-twin', table_id: 'table-b', table_name: 'B', on_default_branch: true },
    ];
    const pageRow = { id: 'table-b', type: 'table', name: 'B' };
    const mainQuery = jest.fn(async (sql: string, _params: unknown[]) => {
      if (sql.includes('FROM internal_table_relations')) return relationOwners;
      if (sql.includes('AS unhydrated')) return [{ unhydrated: 0 }];
      return [{ items: [pageRow], total: 1002, may_use: 10 }];
    });
    const tenantQuery = jest.fn(async (sql: string, _params: unknown[]) => {
      if (sql.includes('SELECT DISTINCT t.relname'))
        return [{ child_relation: 'child-a' }, { child_relation: 'child-b' }, { child_relation: 'child-b-twin' }];
      return [
        { child_relation: 'child-b', parent_relation: 'parent', columns: ['parent_id'], referenced_columns: ['id'] },
      ];
    });
    const result = await findTableDependents(
      { query: mainQuery } as unknown as EntityManager,
      { query: tenantQuery } as unknown as EntityManager,
      { scope, table: { id: 'target', tableName: 'orders' }, pagination: { page: 2, page_size: 1 } }
    );
    expect(mainQuery).toHaveBeenCalledTimes(3);
    const [sql, params] = mainQuery.mock.calls.find(([sql]) => sql.includes('app_use AS'));
    expect(sql).toMatch(/UNION ALL/);
    expect(sql).toMatch(/LIMIT \$\d+ OFFSET \$\d+/);
    expect(params).toContain(
      JSON.stringify([
        { id: 'table-a', name: 'A' },
        { id: 'table-b', name: 'B' },
      ])
    );
    expect(tenantQuery).toHaveBeenCalledTimes(2);
    expect(tenantQuery.mock.calls[0][0]).not.toContain('referenced_columns');
    expect(tenantQuery.mock.calls[1][1]).toEqual(['workspace_workspace', ['parent'], ['child-b', 'child-b-twin']]);
    expect(result.summary).toEqual({ total: 1002, exact: 992, mayUse: 10, unhydrated: 0 });
    expect(result.items).toMatchObject([{ id: 'table-b', detail: 'Foreign key: parent_id -> orders.id' }]);
  });
});
