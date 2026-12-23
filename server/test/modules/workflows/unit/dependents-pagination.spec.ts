import { DataSource } from 'typeorm';
import { findWorkflowDependents } from '@modules/workflows/dependents.repository';

/** @group platform */
describe('findWorkflowDependents', () => {
  it('should execute a single grouped page query and keep totals on a page outside the result', async () => {
    const manager = new DataSource({ type: 'postgres' }).manager;
    const result = { items: [], total: 1000, options: [{ version_name: 'v1', count: 1000 }] };
    const query = jest.spyOn(manager, 'query').mockResolvedValue([result]);
    const found = await findWorkflowDependents(manager, {
      workflowId: 'target',
      coRelationId: 'reference',
      organizationId: 'workspace',
      branchId: 'default',
      defaultBranchId: 'default',
      allBranches: true,
      checkReleased: true,
      types: ['front-end'],
      currentVersionId: 'released',
      version: 'v1',
      page: 21,
      page_size: 50,
    });
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/SELECT DISTINCT ON \(u.id\)/);
    expect(sql).toMatch(/COUNT\(\*\)::int FROM grouped/);
    expect(sql).toMatch(/LIMIT \$\d+ OFFSET \$\d+/);
    expect(params).toEqual(expect.arrayContaining(['target', 'reference', 'v1', 'released']));
    expect(params.slice(-2)).toEqual([50, 1000]);
    expect(found).toEqual(result);
  });
});
