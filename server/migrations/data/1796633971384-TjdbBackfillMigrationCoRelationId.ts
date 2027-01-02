import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode'; // migration-import-allowed: the data-migration contract

const MIGRATION_NAME = 'TjdbBackfillMigrationCoRelationId1796633971384';
const BATCH_SIZE = 1000;

export class TjdbBackfillMigrationCoRelationId1796633971384 implements DataMigration {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = await queryRunner.query(
      `SELECT COUNT(*) FROM internal_table_migrations WHERE co_relation_id IS NULL`
    );
    const total = parseInt(count, 10);
    console.log(`${MIGRATION_NAME}: [START] backfill co_relation_id: ${total}`);

    let done = 0;
    while (done < total) {
      const [, updated] = await queryRunner.query(
        `UPDATE internal_table_migrations SET co_relation_id = id
         WHERE id IN (SELECT id FROM internal_table_migrations WHERE co_relation_id IS NULL LIMIT ${BATCH_SIZE})
         RETURNING id`
      );
      if (!updated) break;
      done += updated;
      console.log(`${MIGRATION_NAME}: [PROGRESS] ${done}/${total} (${Math.round((done / total) * 100)}%)`);
    }
    console.log(`${MIGRATION_NAME}: [SUCCESS] backfill co_relation_id finished.`);
  }

  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    // Replaces the CASCADE FK that `TjdbMigrationBranchFkSetNull1796633971073` dropped.
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conrelid = 'internal_table_migrations'::regclass AND conname = 'fk_internal_table_migrations_branch'
        ) THEN
          ALTER TABLE internal_table_migrations
            ADD CONSTRAINT fk_internal_table_migrations_branch
            FOREIGN KEY (branch_id) REFERENCES organization_git_sync_branches(id) ON DELETE SET NULL NOT VALID;
        END IF;
      END $$
    `);
    // Branches deleted while no FK guarded branch_id would fail the VALIDATE below.
    await queryRunner.query(
      `UPDATE internal_table_migrations m SET branch_id = NULL
       WHERE branch_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM organization_git_sync_branches b WHERE b.id = m.branch_id)`
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS internal_table_migrations_table_co_relation_uniq ON internal_table_migrations (internal_table_id, co_relation_id)`
    );
    await queryRunner.query(
      `ALTER TABLE internal_table_migrations VALIDATE CONSTRAINT fk_internal_table_migrations_branch`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS internal_table_migrations_table_co_relation_uniq`);
    await queryRunner.query(
      `ALTER TABLE internal_table_migrations DROP CONSTRAINT IF EXISTS fk_internal_table_migrations_branch`
    );
    // The backfill is not reversed: the values are harmless and nothing older reads the column.
  }
}
