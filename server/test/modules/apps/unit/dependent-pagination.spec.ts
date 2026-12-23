import { DataSource } from 'typeorm';
import { pageDependentUses } from '@modules/apps/dashboard/dependent-grouping';

/** @group platform */
describe('pageDependentUses', () => {
  it('should count every matching consumer and materialize only the requested page in one query', async () => {
    const manager = new DataSource({ type: 'postgres' }).manager;
    const uses = manager.createQueryBuilder().select('*').from('consumer_uses', 'u');
    const items = Array.from({ length: 50 }, (_, i) => ({ id: `app-${i + 50}` }));
    const query = jest.spyOn(manager, 'query').mockResolvedValue([{ items, total: 1000, options: [] }]);

    const page = await pageDependentUses(manager, uses, 'default', { page: 2, page_size: 50 }, () => ({
      sql: `SELECT DISTINCT pin, 'version' AS version_kind, pin AS version_name,
                   pin AS option_key, NULL::text AS reference_id, FALSE AS released FROM uses`,
      matches: 'TRUE',
    }));

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toMatch(/COUNT\(\*\)::int/);
    expect(sql).toMatch(/COUNT\(DISTINCT .*id\)::int/);
    expect(sql).toMatch(/ORDER BY name, id\s+LIMIT \$\d+ OFFSET \$\d+/);
    expect(params.slice(-2)).toEqual([50, 50]);
    expect(page).toEqual({ items, total: 1000, options: [] });
  });
});
