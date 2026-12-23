import { DataSource } from 'typeorm';
import { findModuleDependents } from '@modules/modules/dependents.repository';

/** @group platform */
describe('findModuleDependents', () => {
  it('should execute a single grouped page query using the requested version and search', async () => {
    const manager = new DataSource({ type: 'postgres' }).manager;
    const items = Array.from({ length: 50 }, (_, i) => ({ id: `app-${i}` }));
    const result = { items, total: 1000, options: [{ version_name: 'v1', count: 1000 }] };
    const query = jest.spyOn(manager, 'query').mockResolvedValue([result]);
    const found = await findModuleDependents(manager, {
      moduleId: 'target',
      coRelationId: 'reference',
      organizationId: 'workspace',
      branchId: 'default',
      defaultBranchId: 'default',
      allBranches: false,
      checkReleased: true,
      types: ['front-end'],
      search: 'a%b',
      currentVersionId: 'released',
      version: 'v1',
      page: 9,
      page_size: 50,
    });
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/SELECT DISTINCT ON \(u.id\)/);
    expect(sql).toMatch(/COUNT\(\*\)::int FROM grouped/);
    expect(sql).toMatch(/LIMIT \$\d+ OFFSET \$\d+/);
    expect(params).toEqual(expect.arrayContaining(['%a\\%b%', 'v1', 'reference']));
    expect(params.slice(-2)).toEqual([50, 400]);
    expect(found).toEqual(result);
  });
});
