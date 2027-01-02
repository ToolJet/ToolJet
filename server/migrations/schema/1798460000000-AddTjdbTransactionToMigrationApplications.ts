import { MigrationInterface, QueryRunner } from 'typeorm';

/** `<server id>:<transaction number>` of the ToolJet Database transaction that runs a raw SQL migration. */
export class AddTjdbTransactionToMigrationApplications1798460000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE internal_table_migration_applications ADD COLUMN IF NOT EXISTS tjdb_transaction text`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE internal_table_migration_applications DROP COLUMN IF EXISTS tjdb_transaction`);
  }
}
