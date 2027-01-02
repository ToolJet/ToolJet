import { MigrationInterface, QueryRunner } from 'typeorm';

export class TjdbGitSyncFoundationsSchema1796633970728 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE internal_table_relations ADD COLUMN IF NOT EXISTS is_synced boolean NOT NULL DEFAULT false`
    );
    await queryRunner.query(
      `ALTER TABLE internal_tables ADD COLUMN IF NOT EXISTS is_dummy boolean NOT NULL DEFAULT false`
    );
    await queryRunner.query(
      `ALTER TABLE organization_git_sync_branches ADD COLUMN IF NOT EXISTS tooljet_db_git_tree_sha VARCHAR(64) DEFAULT NULL`
    );
    await queryRunner.query(`ALTER TABLE internal_table_migrations ADD COLUMN IF NOT EXISTS co_relation_id uuid`);
    // Separate from the ADD COLUMN so existing rows stay NULL (no rewrite); the data migration fills them.
    await queryRunner.query(
      `ALTER TABLE internal_table_migrations ALTER COLUMN co_relation_id SET DEFAULT gen_random_uuid()`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE internal_table_migrations DROP COLUMN IF EXISTS co_relation_id`);
    await queryRunner.query(`ALTER TABLE organization_git_sync_branches DROP COLUMN IF EXISTS tooljet_db_git_tree_sha`);
    // Without the column a dummy reads as a table with no relation, which upgrading again refuses.
    if (await queryRunner.hasColumn('internal_tables', 'is_dummy')) {
      await queryRunner.query(`DELETE FROM internal_tables WHERE is_dummy`);
    }
    await queryRunner.query(`ALTER TABLE internal_tables DROP COLUMN IF EXISTS is_dummy`);
    await queryRunner.query(`ALTER TABLE internal_table_relations DROP COLUMN IF EXISTS is_synced`);
  }
}
