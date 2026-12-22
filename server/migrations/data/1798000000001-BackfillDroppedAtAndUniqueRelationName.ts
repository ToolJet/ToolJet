import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode'; // migration-import-allowed: the data-migration contract

const MIGRATION_NAME = 'BackfillDroppedAtAndUniqueRelationName1798000000001';

export class BackfillDroppedAtAndUniqueRelationName1798000000001 implements DataMigration {
  // Tables dropped before the upgrade keep their relation rows, pinned name included. Unmarked, two of
  // them could hold one name and fail the index build below.
  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] mark relations of dropped tables`);
    const [, updated] = await queryRunner.query(
      `UPDATE internal_table_relations r SET dropped_at = it.deleted_at
         FROM internal_tables it
        WHERE it.id = r.internal_table_id AND it.deleted_at IS NOT NULL AND r.dropped_at IS NULL`
    );
    console.log(`${MIGRATION_NAME}: [SUCCESS] mark relations of dropped tables finished (${updated}).`);
  }

  // The registry's unique index can't see names held per branch and environment.
  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS internal_table_relations_branch_env_name_uniq
         ON internal_table_relations (branch_id, environment_id, table_name)
         WHERE table_name IS NOT NULL AND dropped_at IS NULL`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS internal_table_relations_branch_env_name_uniq`);
    // The backfill is not reversed: nothing older reads dropped_at.
  }
}
