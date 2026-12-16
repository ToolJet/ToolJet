import { MigrationInterface, QueryRunner } from 'typeorm';

// Defaults to true so existing groups keep configuring data sources in every environment.
export class AddEnvironmentAccessToDataSourcesGroupPermissions1797385192000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE data_sources_group_permissions
        ADD COLUMN IF NOT EXISTS can_access_development boolean NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS can_access_staging boolean NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS can_access_production boolean NOT NULL DEFAULT true
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE data_sources_group_permissions
        DROP COLUMN IF EXISTS can_access_development,
        DROP COLUMN IF EXISTS can_access_staging,
        DROP COLUMN IF EXISTS can_access_production
    `);
  }
}
