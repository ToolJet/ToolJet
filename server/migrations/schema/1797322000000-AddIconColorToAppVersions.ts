import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * App icon colour: a palette name (purple, green, ...) beside app_versions.icon, so it is branch-scoped and
 * travels through git with the version. Nullable with no default: NULL means "never set". The triggers that
 * fan it across a branch's version rows come in AddAppIconColorSyncTriggers1797322000001 (data phase).
 */
export class AddIconColorToAppVersions1797322000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE app_versions ADD COLUMN IF NOT EXISTS icon_color character varying(16)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE app_versions DROP COLUMN IF EXISTS icon_color`);
  }
}
