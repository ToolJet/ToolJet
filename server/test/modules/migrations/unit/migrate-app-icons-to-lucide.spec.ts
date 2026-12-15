/// <reference types="jest" />
import { MigrateAppIconsToLucide1797322000002 } from '../../../../migrations/data/1797322000002-MigrateAppIconsToLucide';
import { APP_ICONS } from '@modules/apps/constants';

type Row = { icon: string | null };

// Two tables of icon-only rows; the migration only ever filters and rewrites `icon`.
function fakeQueryRunner(tables: Record<string, Row[]>) {
  const query = jest.fn(async (sql: string, params: unknown[] = []) => {
    const table = /(?:FROM|UPDATE) (\w+)/.exec(sql)![1];
    const rows = tables[table];
    if (sql.startsWith('SELECT COUNT')) return [{ count: String(rows.filter((r) => (params[0] as string[]).includes(r.icon)).length) }];
    const [from, to] = params as string[];
    const hit = rows.filter((r) => r.icon === from);
    hit.forEach((r) => (r.icon = to));
    return [hit.map(() => ({ '?column?': 1 })), hit.length]; // the pg driver's shape for UPDATE ... RETURNING
  });
  return { queryRunner: { query } as any, tables };
}

const LEGACY = [
  ['apps', 'blocks'],
  ['archive', 'briefcase-business'],
  ['floppydisk', 'file-text'],
  ['layers', 'layers'],
  ['folderupload', 'folder-up'],
  ['grid', 'grid-2x2'],
  ['home', 'store'],
  ['sentfast', 'send'],
  ['server', 'rows-3'],
  ['globe', 'globe'],
  ['share', 'share-2'],
  ['shield', 'shield-check'],
  ['sun', 'sun'],
  ['table', 'table-2'],
  ['menuhome', 'house'],
  ['draghandle', 'grip-vertical'],
];

describe('MigrateAppIconsToLucide migration', () => {
  const migration = new MigrateAppIconsToLucide1797322000002();

  beforeAll(() => jest.spyOn(console, 'log').mockImplementation(() => undefined));
  afterAll(() => jest.restoreAllMocks());

  it('rewrites each legacy name on app_versions and apps to the lucide name product chose', async () => {
    const { queryRunner, tables } = fakeQueryRunner({
      app_versions: LEGACY.map(([legacy]) => ({ icon: legacy })),
      apps: LEGACY.map(([legacy]) => ({ icon: legacy })),
    });
    await migration.up(queryRunner);

    const expected = LEGACY.map(([, lucide]) => ({ icon: lucide }));
    expect(tables.app_versions).toEqual(expected);
    expect(tables.apps).toEqual(expected);
  });

  it('leaves empty and unknown icons alone', async () => {
    const { queryRunner, tables } = fakeQueryRunner({
      app_versions: [{ icon: null }, { icon: '' }, { icon: 'IconCustom' }],
      apps: [],
    });
    await migration.up(queryRunner);

    expect(tables.app_versions).toEqual([{ icon: null }, { icon: '' }, { icon: 'IconCustom' }]);
  });

  it('is safe to run twice', async () => {
    const { queryRunner, tables } = fakeQueryRunner({ app_versions: [{ icon: 'apps' }], apps: [{ icon: 'home' }] });
    await migration.up(queryRunner);
    await migration.up(queryRunner);

    expect(tables).toEqual({ app_versions: [{ icon: 'blocks' }], apps: [{ icon: 'store' }] });
  });

  it('maps only onto icons new apps can be given', () => {
    LEGACY.forEach(([, lucide]) => expect(APP_ICONS).toContain(lucide));
  });
});
