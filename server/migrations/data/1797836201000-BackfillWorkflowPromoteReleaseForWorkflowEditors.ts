import { MigrationInterface, QueryRunner } from 'typeorm';

const MIGRATION_NAME = 'BackfillWorkflowPromoteReleaseForWorkflowEditors1797836201000';

// Admin groups and groups that can edit workflows keep promoting and releasing them after the new flags arrive.
export class BackfillWorkflowPromoteReleaseForWorkflowEditors1797836201000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const workflowEditorGroups = `
      SELECT gp.group_id
      FROM granular_permissions gp
      JOIN apps_group_permissions agp ON agp.granular_permission_id = gp.id
      WHERE gp.type = 'workflow' AND agp.can_edit = true
      UNION
      SELECT gp.group_id
      FROM granular_permissions gp
      JOIN folders_group_permissions fgp ON fgp.granular_permission_id = gp.id
      WHERE gp.type = 'workflow_folder' AND (fgp.can_edit_apps = true OR fgp.can_edit_folder = true)
      UNION
      SELECT id FROM permission_groups WHERE name = 'admin' AND type = 'default'
    `;
    const [{ total }] = await queryRunner.query(
      `SELECT COUNT(*)::int AS total FROM permission_groups WHERE id IN (${workflowEditorGroups})`
    );
    console.log(`${MIGRATION_NAME}: [START] Enable workflow promote and release: ${total}`);
    await queryRunner.query(
      `UPDATE permission_groups SET workflow_promote = true, workflow_release = true WHERE id IN (${workflowEditorGroups})`
    );
    console.log(`${MIGRATION_NAME}: [PROGRESS] ${total}/${total} (100%)`);
    console.log(`${MIGRATION_NAME}: [SUCCESS] Enable workflow promote and release finished.`);
  }

  public async down(): Promise<void> {
    // Not reversible: a backfilled flag cannot be told apart from one a user set later.
  }
}
