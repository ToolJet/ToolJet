/** @group database */
import { DataSource, QueryRunner } from 'typeorm';
import { APP_ICONS } from '@modules/apps/constants';
import { MigrateAppIconsToLucide1797322000002 } from '@migrations/data/1797322000002-MigrateAppIconsToLucide';
import { createScratchDatabase, dropScratchDatabase, postgres } from '../fixtures/harness';

const LEGACY_TO_LUCIDE: Record<string, string> = {
  apps: 'blocks',
  archive: 'briefcase-business',
  floppydisk: 'file-text',
  layers: 'layers',
  folderupload: 'folder-up',
  grid: 'grid-2x2',
  home: 'store',
  sentfast: 'send',
  server: 'rows-3',
  globe: 'globe',
  share: 'share-2',
  shield: 'shield-check',
  sun: 'sun',
  table: 'table-2',
  menuhome: 'house',
  draghandle: 'grip-vertical',
};

describe('Migrate app icons to lucide names', () => {
  const database = `tooljet_icons_lucide_${process.pid}`;
  let db: DataSource;
  let runner: QueryRunner;
  const migration = new MigrateAppIconsToLucide1797322000002();

  beforeAll(async () => {
    await createScratchDatabase(database);
    db = await new DataSource({ type: 'postgres', ...postgres, database }).initialize();
  });

  beforeEach(async () => {
    runner = db.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    await runner.query(`
      CREATE TEMP TABLE apps (id serial PRIMARY KEY, icon text);
      CREATE TEMP TABLE app_versions (id serial PRIMARY KEY, icon text);
    `);
  });

  afterEach(async () => {
    await runner.rollbackTransaction();
    await runner.release();
  });

  afterAll(async () => {
    await db?.destroy();
    await dropScratchDatabase(database);
  });

  const seed = async (table: 'apps' | 'app_versions', icons: Array<string | null>) => {
    for (const icon of icons) await runner.query(`INSERT INTO ${table} (icon) VALUES ($1)`, [icon]);
  };
  const stored = async (table: 'apps' | 'app_versions') =>
    (await runner.query(`SELECT icon FROM ${table} ORDER BY id`)).map((row: { icon: string | null }) => row.icon);

  it('should rewrite every legacy name on both tables', async () => {
    const legacy = Object.keys(LEGACY_TO_LUCIDE);
    await seed('app_versions', legacy);
    await seed('apps', legacy);

    await migration.up(runner);

    const expected = Object.values(LEGACY_TO_LUCIDE);
    expect(await stored('app_versions')).toEqual(expected);
    expect(await stored('apps')).toEqual(expected);
  });

  it('should leave empty, unknown and already-lucide values alone', async () => {
    const untouched = [null, '', 'custom-icon', 'blocks', 'briefcase-business'];
    await seed('app_versions', untouched);

    await migration.up(runner);

    expect(await stored('app_versions')).toEqual(untouched);
  });

  it('should give the same result when run twice', async () => {
    await seed('app_versions', ['apps', 'home', 'layers']);
    await migration.up(runner);
    await migration.up(runner);
    expect(await stored('app_versions')).toEqual(['blocks', 'store', 'layers']);
  });

  it('should only write names the icon list knows', () => {
    Object.values(LEGACY_TO_LUCIDE).forEach((name) => expect(APP_ICONS).toContain(name));
  });
});
