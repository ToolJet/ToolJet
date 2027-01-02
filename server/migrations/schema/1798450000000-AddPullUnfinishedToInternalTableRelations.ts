import { MigrationInterface, QueryRunner } from 'typeorm';

/** A pull added this table to the branch and its history has not run to the end yet. */
export class AddPullUnfinishedToInternalTableRelations1798450000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE internal_table_relations ADD COLUMN IF NOT EXISTS pull_unfinished boolean NOT NULL DEFAULT false`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE internal_table_relations DROP COLUMN IF EXISTS pull_unfinished`);
  }
}
