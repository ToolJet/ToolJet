import { INestApplication } from '@nestjs/common';
import { groupDependentsByApp, pageDependentUses } from '@modules/apps/dashboard/dependent-grouping';
import { tableDependentsPageQuery, TableUseRow } from '@modules/tooljet-db/dependents.queries';
import { closeTestApp, getDefaultDataSource, initTestApp } from 'test-helper';

/** @group platform */
describe('SQL dependent grouping and pagination', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  it('should return a bounded page of distinct consumers with the full count and version options', async () => {
    const manager = getDefaultDataSource().manager;
    const uses = manager
      .createQueryBuilder()
      .select('*')
      .from(
        `(
      SELECT lpad(i::text, 4, '0') AS id, 'Consumer ' || lpad((i / 2)::text, 4, '0') AS name,
             pin, branch AS use_branch_id, branch = 'feature' AS in_released_version
      FROM generate_series(1, 1000) i
      CROSS JOIN (VALUES ('v1', 'default'), ('v2', 'feature'), ('v3', 'default')) pins(pin, branch)
    )`,
        'u'
      );
    const resolve = () => ({
      sql: `SELECT DISTINCT pin, 'version' AS version_kind, CASE WHEN pin = 'v3' THEN 'v1' ELSE pin END AS version_name,
                   CASE WHEN pin = 'v3' THEN 'v1' ELSE pin END AS option_key,
                   NULL::text AS reference_id, FALSE AS released FROM uses`,
      matches: `p.pin <> 'v3'`,
    });
    const rows = await uses.clone().orderBy('name').addOrderBy('id').addOrderBy('pin').getRawMany<{
      id: string;
      name: string;
      use_branch_id: string;
      pin: string;
      in_released_version: boolean;
    }>();
    const expected = groupDependentsByApp(
      rows.map((row) => ({ row })),
      'default',
      (use) => use.row.pin !== 'v3'
    );
    const page = await pageDependentUses(manager, uses, 'default', { page: 19, page_size: 50 }, resolve);
    expect(page.total).toBe(1000);
    expect(page.items).toHaveLength(50);
    expect(page.items.map((row) => ({ id: row.id, pin: row.pin, released: row.in_released_version }))).toEqual(
      expected.slice(900, 950).map(({ shown, released }) => ({ id: shown.row.id, pin: shown.row.pin, released }))
    );
    expect(page.options).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ count: 1000, option_key: 'v1' }),
        expect.objectContaining({ count: 1000, option_key: 'v2' }),
      ])
    );
    const empty = await pageDependentUses(manager, uses, 'default', { page: 21, page_size: 50 }, resolve);
    expect(empty).toEqual({ ...page, items: [] });
  });

  it('should order table consumers by the same name and id comparison as the full lookup', async () => {
    const manager = getDefaultDataSource().manager;
    const names = [null, 'alpha', 'Alpha', 'Álpha', 'A\u0301lpha', 'Beta'];
    const rows = names.map((name, index) => ({
      id: `00000000-0000-0000-0000-${String(index).padStart(12, '0')}`,
      name,
    }));
    const foreignKey = { id: '00000000-0000-0000-0000-000000000006', name: 'alpha' };
    const uses = {
      sql: `SELECT id, 'front-end'::text AS type, NULL::text AS slug, name,
                   NULL::uuid AS owner_id, NULL::text AS owner_first_name, NULL::text AS owner_last_name,
                   NULL::uuid AS folder_id, NULL::uuid AS use_branch_id, FALSE AS in_released_version, FALSE AS may_use
            FROM jsonb_to_recordset($1::jsonb) AS u(id uuid, name text)`,
      params: [JSON.stringify(rows)],
    };
    const expected = [...rows, foreignKey].sort(
      (a, b) => (a.name ?? '').localeCompare(b.name ?? '') || a.id.localeCompare(b.id)
    );
    for (const page of [1, 2, 3, 4]) {
      const query = tableDependentsPageQuery(uses, [foreignKey], null, { page, page_size: 2 });
      const [found] = await manager.query<{ total: number; items: TableUseRow[] }[]>(query.sql, query.params);
      expect(found.total).toBe(7);
      expect(found.items.map(({ id, name }) => ({ id, name }))).toEqual(expected.slice((page - 1) * 2, page * 2));
    }
  });
});
