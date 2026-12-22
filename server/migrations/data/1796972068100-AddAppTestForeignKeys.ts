import { MigrationInterface, QueryRunner } from 'typeorm';

const MIGRATION_NAME = 'AddAppTestForeignKeys1796972068100';

type ForeignKey = { table: string; column: string; references: string; onDelete: 'CASCADE' };

/**
 * Adds the App tests tables' keys to apps, app_versions and organizations, each NOT VALID, in beforeCommit(): a new key
 * takes SHARE ROW EXCLUSIVE on the table it references until commit, so this step runs last and stays short.
 * ValidateAppTestForeignKeys1796972068200 validates them after writes open again. A column that already has a key is
 * skipped, which covers databases that created these tables with the keys inline, and a rerun.
 */
export class AddAppTestForeignKeys1796972068100 implements MigrationInterface {
  /** Static: a migration file exports only its class. The cleanup validates these keys. */
  static readonly FOREIGN_KEYS: readonly ForeignKey[] = [
    { table: 'app_test_runs', column: 'app_id', references: 'apps', onDelete: 'CASCADE' },
    { table: 'app_test_runs', column: 'app_version_id', references: 'app_versions', onDelete: 'CASCADE' },
    { table: 'app_test_policies', column: 'organization_id', references: 'organizations', onDelete: 'CASCADE' },
    { table: 'app_test_settings', column: 'app_id', references: 'apps', onDelete: 'CASCADE' },
  ];

  public async up(): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] App tests foreign keys: deferred to before commit`);
  }

  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    const foreignKeys = AddAppTestForeignKeys1796972068100.FOREIGN_KEYS;
    const total = foreignKeys.length;
    let done = 0;
    for (const { table, column, references, onDelete } of foreignKeys) {
      const [{ exists }] = await queryRunner.query(
        `SELECT EXISTS (
           SELECT 1 FROM pg_constraint c
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
           WHERE c.contype = 'f' AND c.conrelid = $1::regclass AND a.attname = $2
         ) AS "exists"`,
        [table, column]
      );
      if (!exists) {
        await queryRunner.query(
          `ALTER TABLE ${table} ADD CONSTRAINT fk_${table}_${column} FOREIGN KEY (${column}) REFERENCES ${references} (id) ON DELETE ${onDelete} NOT VALID`
        );
      }
      done += 1;
      console.log(`${MIGRATION_NAME}: [PROGRESS] ${done}/${total} (${Math.round((done / total) * 100)}%)`);
    }
    console.log(`${MIGRATION_NAME}: [SUCCESS] App tests foreign keys finished.`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const { table, column } of [...AddAppTestForeignKeys1796972068100.FOREIGN_KEYS].reverse()) {
      await queryRunner.query(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS fk_${table}_${column}`);
    }
  }
}
