import { MigrationInterface, QueryRunner } from 'typeorm';

// Default true keeps existing access.
export class AddEnvironmentAccessToFoldersGroupPermissions1797590344000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE folders_group_permissions
        ADD COLUMN IF NOT EXISTS can_access_development boolean NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS can_access_staging boolean NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS can_access_production boolean NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS can_access_released boolean NOT NULL DEFAULT true
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE folders_group_permissions
        DROP COLUMN IF EXISTS can_access_development,
        DROP COLUMN IF EXISTS can_access_staging,
        DROP COLUMN IF EXISTS can_access_production,
        DROP COLUMN IF EXISTS can_access_released
    `);
  }
}
