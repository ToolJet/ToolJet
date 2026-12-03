/**
 * Covers: migrations/data/1796279169310-BackfillTableButtonIconColor.ts. A solid Table button saved with the old
 * default icon colour `var(--cc-default-icon)` rendered a white icon; the button column now draws the saved colour as
 * is, so the migration writes `#FFFFFF` onto those buttons and they keep looking the same. Runs the real class on a
 * scratch database, in one transaction as the data phase does.
 * @group database
 */
import { DataSource, QueryRunner } from 'typeorm';
import { createScratchDatabase, dropScratchDatabase, postgres } from '../fixtures/harness';
import { BackfillTableButtonIconColor1796279169310 } from '../../../../migrations/data/1796279169310-BackfillTableButtonIconColor';

const VERSION = '11111111-1111-1111-1111-111111111111';
const OTHER_VERSION = '22222222-2222-2222-2222-222222222222';
const OLD_DEFAULT = 'var(--cc-default-icon)';

const tableWith = (buttons: Record<string, unknown>[]) => ({
  columns: {
    value: [
      { id: 'col-name', name: 'name', columnType: 'string' },
      { id: 'col-actions', name: 'actions', columnType: 'button', buttons },
    ],
  },
});

describe('BackfillTableButtonIconColor: solid buttons keep their white icon', () => {
  const database = `tooljet_migration_table_button_icon_${process.pid}`;
  let db: DataSource;

  beforeEach(async () => {
    await createScratchDatabase(database);
    db = await new DataSource({ type: 'postgres', ...postgres, database }).initialize();
    await db.query(`
      CREATE TABLE pages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), app_version_id uuid NOT NULL);
      CREATE TABLE components (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE NOT NULL, type text NOT NULL,
        page_id uuid NOT NULL REFERENCES pages (id), properties json);
      CREATE TABLE app_history (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(), app_version_id uuid NOT NULL,
        parent_id uuid REFERENCES app_history (id));
      INSERT INTO pages (app_version_id) VALUES ('${VERSION}'), ('${OTHER_VERSION}');
      INSERT INTO app_history (app_version_id) VALUES ('${VERSION}'), ('${OTHER_VERSION}')`);
  }, 60_000);

  afterEach(async () => {
    await db?.destroy().catch(() => undefined);
    await dropScratchDatabase(database);
  }, 60_000);

  /** Stores the properties text exactly as given, the way a json column keeps it. */
  async function save(name: string, type: string, properties: string | null, version = VERSION) {
    await db.query(
      `INSERT INTO components (name, type, page_id, properties)
       VALUES ($1, $2, (SELECT id FROM pages WHERE app_version_id = $3), $4::json)`,
      [name, type, version, properties]
    );
  }

  async function stored(name: string) {
    const [row] = await db.query(`SELECT properties FROM components WHERE name = $1`, [name]);
    return row.properties;
  }

  async function inTransaction(step: (queryRunner: QueryRunner) => Promise<void>) {
    const queryRunner = db.createQueryRunner();
    await queryRunner.startTransaction();
    try {
      await step(queryRunner);
      await queryRunner.commitTransaction();
    } finally {
      if (queryRunner.isTransactionActive) await queryRunner.rollbackTransaction();
      await queryRunner.release();
    }
  }

  const up = () => inTransaction((queryRunner) => new BackfillTableButtonIconColor1796279169310().up(queryRunner));

  it('should whiten only solid buttons with the old default, and clear only the changed versions history', async () => {
    await save(
      'table',
      'Table',
      JSON.stringify(
        tableWith([
          { id: 'solid', buttonType: 'solid', buttonIconColor: OLD_DEFAULT },
          { id: 'untyped', buttonIconColor: OLD_DEFAULT },
          { id: 'outline', buttonType: 'outline', buttonIconColor: OLD_DEFAULT },
          { id: 'custom', buttonType: 'solid', buttonIconColor: '#FF0000' },
        ])
      )
    );
    await save(
      'table-custom',
      'Table',
      JSON.stringify(tableWith([{ id: 'custom', buttonType: 'solid', buttonIconColor: '#FF0000' }])),
      OTHER_VERSION
    );
    await save('table-fx-columns', 'Table', JSON.stringify({ columns: { value: '{{[]}}' } }), OTHER_VERSION);
    await save('text', 'Text', JSON.stringify({ text: { value: OLD_DEFAULT } }), OTHER_VERSION);

    await up();

    expect(await stored('table')).toEqual(
      tableWith([
        { id: 'solid', buttonType: 'solid', buttonIconColor: '#FFFFFF' },
        { id: 'untyped', buttonIconColor: '#FFFFFF' },
        { id: 'outline', buttonType: 'outline', buttonIconColor: OLD_DEFAULT },
        { id: 'custom', buttonType: 'solid', buttonIconColor: '#FF0000' },
      ])
    );
    expect(await stored('table-custom')).toEqual(
      tableWith([{ id: 'custom', buttonType: 'solid', buttonIconColor: '#FF0000' }])
    );
    expect(await stored('table-fx-columns')).toEqual({ columns: { value: '{{[]}}' } });
    expect(await stored('text')).toEqual({ text: { value: OLD_DEFAULT } });
    // Nothing in the other version changed, so its undo history stays.
    expect(await db.query('SELECT app_version_id FROM app_history')).toEqual([{ app_version_id: OTHER_VERSION }]);
  }, 120_000);

  it('should keep an escaped NUL or half an emoji elsewhere in the properties', async () => {
    const button = `{"id":"solid","buttonType":"solid","buttonIconColor":"${OLD_DEFAULT}"}`;
    await save(
      'table-nul',
      'Table',
      `{"title":{"value":"a\\u0000b \\ud83d"},"columns":{"value":[{"id":"c","columnType":"button","buttons":[${button}]}]}}`
    );

    await up();

    const [{ properties }] = await db.query(`SELECT properties::text AS properties FROM components`);
    expect(properties).toBe(
      '{"title":{"value":"a\\u0000b \\ud83d"},"columns":{"value":[{"id":"c","columnType":"button","buttons":[{"id":"solid","buttonType":"solid","buttonIconColor":"#FFFFFF"}]}]}}'
    );
  }, 120_000);

  it('should change nothing when it runs again', async () => {
    await save(
      'table',
      'Table',
      JSON.stringify(tableWith([{ id: 'solid', buttonType: 'solid', buttonIconColor: OLD_DEFAULT }]))
    );

    await up();
    const once = await stored('table');
    await up();

    expect(await stored('table')).toEqual(once);
  }, 120_000);
});
