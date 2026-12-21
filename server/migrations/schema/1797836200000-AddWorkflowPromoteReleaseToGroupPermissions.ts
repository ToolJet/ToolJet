import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWorkflowPromoteReleaseToGroupPermissions1797836200000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const [{ lock_timeout: previousLockTimeout }] = await queryRunner.query('SHOW lock_timeout');
    await queryRunner.query("SET LOCAL lock_timeout = '10s'");
    await queryRunner.query(`
      ALTER TABLE permission_groups
        ADD COLUMN IF NOT EXISTS workflow_promote boolean NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS workflow_release boolean NOT NULL DEFAULT false
    `);
    await queryRunner.query("SELECT set_config('lock_timeout', $1, true)", [previousLockTimeout]);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE permission_groups
        DROP COLUMN IF EXISTS workflow_promote,
        DROP COLUMN IF EXISTS workflow_release
    `);
  }
}
