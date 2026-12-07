import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'AddAppCommentForeignKeys1796620507001';

type ForeignKey = {
  table: string;
  column: string;
  references: string;
  onDelete: 'CASCADE' | 'SET NULL';
};

// Keys from CreateAppCommentThreads1796620507000's tables to tables that already exist. Adding one takes
// SHARE ROW EXCLUSIVE on the table it references, so the schema migration leaves them out. A comment outlives its
// author: deleting a user keeps the comment with no author.
const FOREIGN_KEYS: ForeignKey[] = [
  { table: 'app_comment_threads', column: 'organization_id', references: 'organizations', onDelete: 'CASCADE' },
  { table: 'app_comment_threads', column: 'app_id', references: 'apps', onDelete: 'CASCADE' },
  { table: 'app_comment_threads', column: 'created_by', references: 'users', onDelete: 'SET NULL' },
  { table: 'app_comments', column: 'user_id', references: 'users', onDelete: 'SET NULL' },
];

/**
 * Adds the foreign keys listed above in beforeCommit(): each one NOT VALID, then validated, so the locks are taken last
 * and held briefly. A column that already has a key is skipped, so a rerun does nothing.
 */
export class AddAppCommentForeignKeys1796620507001 implements DataMigration {
  public async up(): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] App comment foreign keys: deferred to before commit`);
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
    console.log(`${MIGRATION_NAME}: [SUCCESS] App comment foreign keys finished.`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const { table, column } of [...FOREIGN_KEYS].reverse()) {
      await queryRunner.query(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS fk_${table}_${column}`);
    }
  }
}
