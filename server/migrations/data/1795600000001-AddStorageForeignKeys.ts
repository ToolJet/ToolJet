import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'AddStorageForeignKeys1795600000001';

type ForeignKey = {
  table: string;
  column: string;
  references: string;
  onDelete: 'CASCADE' | 'SET NULL' | 'RESTRICT';
};

// Keys from the file storage tables to tables that already exist, left out of AddStorageTables1795600000000: adding
// one takes SHARE ROW EXCLUSIVE on the table it references, which would stop writes to organizations, app_environments
// and users while old pods serve. Keys between the storage tables stay inline in that migration.
const FOREIGN_KEYS: ForeignKey[] = [
  { table: 'storage_settings', column: 'organization_id', references: 'organizations', onDelete: 'CASCADE' },
  { table: 'storage_buckets', column: 'organization_id', references: 'organizations', onDelete: 'CASCADE' },
  { table: 'storage_objects', column: 'organization_id', references: 'organizations', onDelete: 'CASCADE' },
  { table: 'storage_objects', column: 'environment_id', references: 'app_environments', onDelete: 'RESTRICT' },
  { table: 'storage_objects', column: 'uploaded_by', references: 'users', onDelete: 'SET NULL' },
];

/**
 * Adds the foreign keys listed above in beforeCommit(): each one NOT VALID, then validated, so the locks are taken last
 * and held briefly. A column that already has a key is skipped, which covers a rerun.
 */
export class AddStorageForeignKeys1795600000001 implements DataMigration {
  public async up(): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] Storage foreign keys: deferred to before commit`);
  }

  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    const total = FOREIGN_KEYS.length;
    let done = 0;
    for (const { table, column, references, onDelete } of FOREIGN_KEYS) {
      const [{ exists }] = await queryRunner.query(
        `SELECT EXISTS (
           SELECT 1 FROM pg_constraint c
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
           WHERE c.contype = 'f' AND c.conrelid = $1::regclass AND a.attname = $2
         ) AS "exists"`,
        [table, column]
      );
      if (!exists) {
        const name = `fk_${table}_${column}`;
        await queryRunner.query(
          `ALTER TABLE ${table} ADD CONSTRAINT ${name} FOREIGN KEY (${column}) REFERENCES ${references} (id) ON DELETE ${onDelete} NOT VALID`
        );
        // SHARE UPDATE EXCLUSIVE: blocks neither reads nor writes.
        await queryRunner.query(`ALTER TABLE ${table} VALIDATE CONSTRAINT ${name}`);
      }
      done += 1;
      console.log(`${MIGRATION_NAME}: [PROGRESS] ${done}/${total} (${Math.round((done / total) * 100)}%)`);
    }
    console.log(`${MIGRATION_NAME}: [SUCCESS] Storage foreign keys finished.`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const { table, column } of [...FOREIGN_KEYS].reverse()) {
      await queryRunner.query(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS fk_${table}_${column}`);
    }
  }
}
