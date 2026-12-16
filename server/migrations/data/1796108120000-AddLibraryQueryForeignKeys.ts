import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'AddLibraryQueryForeignKeys1796108120000';

type ForeignKey = {
  table: string;
  column: string;
  references: string;
  onDelete: 'CASCADE' | 'SET NULL';
};

// Keys from the Query Library's new tables to tables that already exist. The schema migrations that create these
// tables leave them out: adding one takes SHARE ROW EXCLUSIVE on the table it references, which would stop writes to
// organizations, data_sources and app_environments while old pods serve. Keys between the library's own tables stay
// inline.
const FOREIGN_KEYS: ForeignKey[] = [
  // CreateLibraryQueryVersions1792500000000
  { table: 'library_query_folders', column: 'organization_id', references: 'organizations', onDelete: 'CASCADE' },
  { table: 'library_queries', column: 'organization_id', references: 'organizations', onDelete: 'CASCADE' },
  // A deleted data source leaves the snapshot in place; running it then reports the source as gone.
  { table: 'library_query_versions', column: 'data_source_id', references: 'data_sources', onDelete: 'SET NULL' },
  // AddLibraryQueryLifecycle1792600000000
  {
    table: 'library_query_versions',
    column: 'current_environment_id',
    references: 'app_environments',
    onDelete: 'SET NULL',
  },
  { table: 'library_query_drafts', column: 'data_source_id', references: 'data_sources', onDelete: 'SET NULL' },
];

/**
 * Adds the foreign keys listed above in beforeCommit(): each one NOT VALID, then validated, so the locks are taken last
 * and held briefly. A column that already has a key is skipped, which covers databases that ran these tables' first
 * versions with the keys inline, and a rerun.
 */
export class AddLibraryQueryForeignKeys1796108120000 implements DataMigration {
  public async up(): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] Query Library foreign keys: deferred to before commit`);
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
    console.log(`${MIGRATION_NAME}: [SUCCESS] Query Library foreign keys finished.`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const { table, column } of [...FOREIGN_KEYS].reverse()) {
      await queryRunner.query(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS fk_${table}_${column}`);
    }
  }
}
