import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'AddDataSourceDashboardForeignKeys1797523657934';

type ForeignKey = { table: string; column: string; references: string; onDelete: 'CASCADE' | 'SET NULL'; name: string };

// Keys that AddDataSourceDashboardSchema1793300000000 adds from its new columns and table to tables that already
// exist. Adding one takes SHARE ROW EXCLUSIVE on the referenced table, which would stop writes to users, data_sources,
// organization_git_sync_branches and organization_constants while old pods serve.
const FOREIGN_KEYS: ForeignKey[] = [
  { table: 'data_sources', column: 'created_by', references: 'users', onDelete: 'SET NULL', name: 'fk_data_sources_created_by' },
  { table: 'user_data_source_activity', column: 'user_id', references: 'users', onDelete: 'CASCADE', name: 'fk_user_data_source_activity_user' },
  { table: 'user_data_source_activity', column: 'data_source_id', references: 'data_sources', onDelete: 'CASCADE', name: 'fk_user_data_source_activity_data_source' },
  { table: 'user_data_source_activity', column: 'branch_id', references: 'organization_git_sync_branches', onDelete: 'CASCADE', name: 'fk_user_data_source_activity_branch' },
  { table: 'pinned_items', column: 'data_source_id', references: 'data_sources', onDelete: 'CASCADE', name: 'fk_pinned_items_data_source' },
  { table: 'pinned_items', column: 'constant_id', references: 'organization_constants', onDelete: 'CASCADE', name: 'fk_pinned_items_constant' },
];

/**
 * Adds the foreign keys above in beforeCommit(): each one NOT VALID, then validated, so the locks are taken last and
 * held briefly. A column that already has a key is skipped, which covers databases that ran the schema migration with
 * the keys inline, and a rerun.
 */
export class AddDataSourceDashboardForeignKeys1797523657934 implements DataMigration {
  public async up(): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] Data source dashboard foreign keys: deferred to before commit`);
  }

  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    for (const { table, column, references, onDelete, name } of FOREIGN_KEYS) {
      const [{ exists }] = await queryRunner.query(
        `SELECT EXISTS (
           SELECT 1 FROM pg_constraint c
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
           WHERE c.contype = 'f' AND c.conrelid = $1::regclass AND a.attname = $2
         ) AS "exists"`,
        [table, column]
      );
      if (exists) continue;
      await queryRunner.query(
        `ALTER TABLE ${table} ADD CONSTRAINT ${name} FOREIGN KEY (${column}) REFERENCES ${references} (id) ON DELETE ${onDelete} NOT VALID`
      );
      // SHARE UPDATE EXCLUSIVE: blocks neither reads nor writes.
      await queryRunner.query(`ALTER TABLE ${table} VALIDATE CONSTRAINT ${name}`);
    }
    console.log(`${MIGRATION_NAME}: [SUCCESS] Data source dashboard foreign keys finished.`);
  }

  public async down(): Promise<void> {
    // The keys are dropped by AddDataSourceDashboardSchema1793300000000.down().
  }
}
