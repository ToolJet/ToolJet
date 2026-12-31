import { MigrationInterface, QueryRunner } from 'typeorm';

/** The upload rule that refuses a ZIP holding a program, another archive or a password. On for every workspace. */
export class AddStorageRiskyArchiveRule1795600000003 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'ALTER TABLE storage_settings ADD COLUMN IF NOT EXISTS block_risky_archives boolean NOT NULL DEFAULT true'
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE storage_settings DROP COLUMN IF EXISTS block_risky_archives');
  }
}
