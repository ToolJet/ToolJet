import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'AddDashboardV2ForeignKeysAndIndexes1797523656908';

type ForeignKey = { table: string; column: string; references: string };

// Keys from the tables CreateDashboardV2Tables1791000000000 creates to tables that already exist. Adding one takes
// SHARE ROW EXCLUSIVE on the referenced table, which would stop writes to users, apps, folders and
// organization_git_sync_branches while old pods serve. All of them are ON DELETE CASCADE.
const FOREIGN_KEYS: ForeignKey[] = [
  { table: 'user_app_activity', column: 'user_id', references: 'users' },
  { table: 'user_app_activity', column: 'app_id', references: 'apps' },
  { table: 'user_app_activity', column: 'branch_id', references: 'organization_git_sync_branches' },
  { table: 'pinned_items', column: 'user_id', references: 'users' },
  { table: 'pinned_items', column: 'branch_id', references: 'organization_git_sync_branches' },
  { table: 'pinned_items', column: 'app_id', references: 'apps' },
  { table: 'pinned_items', column: 'folder_id', references: 'folders' },
];

// CREATE INDEX without CONCURRENTLY blocks writes to its table until commit; apps and folders are small enough.
const INDEXES = [
  'CREATE INDEX IF NOT EXISTS idx_apps_organization_id_type ON apps (organization_id, type)',
  'CREATE INDEX IF NOT EXISTS idx_folders_organization_id_type ON folders (organization_id, type)',
];

/**
 * Adds the foreign keys and indexes above in beforeCommit(): each key NOT VALID, then validated, so the locks are
 * taken last and held briefly. A column that already has a key is skipped, which covers databases that ran the
 * table's first version with the keys inline, and a rerun.
 */
export class AddDashboardV2ForeignKeysAndIndexes1797523656908 implements DataMigration {
  public async up(): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] Dashboard v2 foreign keys and indexes: deferred to before commit`);
  }

  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    for (const { table, column, references } of FOREIGN_KEYS) {
      const [{ exists }] = await queryRunner.query(
        `SELECT EXISTS (
           SELECT 1 FROM pg_constraint c
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
           WHERE c.contype = 'f' AND c.conrelid = $1::regclass AND a.attname = $2
         ) AS "exists"`,
        [table, column]
      );
      if (exists) continue;
      const name = `fk_${table}_${column}`;
      await queryRunner.query(
        `ALTER TABLE ${table} ADD CONSTRAINT ${name} FOREIGN KEY (${column}) REFERENCES ${references} (id) ON DELETE CASCADE NOT VALID`
      );
      // SHARE UPDATE EXCLUSIVE: blocks neither reads nor writes.
      await queryRunner.query(`ALTER TABLE ${table} VALIDATE CONSTRAINT ${name}`);
    }
    for (const index of INDEXES) await queryRunner.query(index);
    console.log(`${MIGRATION_NAME}: [SUCCESS] Dashboard v2 foreign keys and indexes finished.`);
  }

  public async down(): Promise<void> {
    // The tables and indexes are dropped by CreateDashboardV2Tables1791000000000.down().
  }
}
