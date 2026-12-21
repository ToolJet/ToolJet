import { MigrationInterface, QueryRunner } from 'typeorm';

const MIGRATION_NAME = 'GrantAllEnvironmentsToExistingWorkflowPermissions1797836202000';

// Existing workflow grants keep every environment.
export class GrantAllEnvironmentsToExistingWorkflowPermissions1797836202000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const pendingGrants = `
      FROM granular_permissions gp
      WHERE agp.granular_permission_id = gp.id
        AND gp.type = 'workflow'
        AND NOT (agp.can_access_development AND agp.can_access_staging
                 AND agp.can_access_production AND agp.can_access_released)
    `;
    const [{ total }] = await queryRunner.query(
      `SELECT COUNT(*)::int AS total FROM apps_group_permissions agp WHERE EXISTS (SELECT 1 ${pendingGrants})`
    );
    console.log(`${MIGRATION_NAME}: [START] Grant all environments to workflow permissions: ${total}`);
    await queryRunner.query(`
      UPDATE apps_group_permissions agp
      SET can_access_development = true, can_access_staging = true,
          can_access_production = true, can_access_released = true
      ${pendingGrants}
    `);
    console.log(`${MIGRATION_NAME}: [PROGRESS] ${total}/${total} (100%)`);
    console.log(`${MIGRATION_NAME}: [SUCCESS] Grant all environments to workflow permissions finished.`);
  }

  public async down(): Promise<void> {
    // Not reversible: the old values were never enforced.
  }
}
