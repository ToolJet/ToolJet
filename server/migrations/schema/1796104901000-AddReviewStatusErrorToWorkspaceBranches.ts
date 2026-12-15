import { MigrationInterface, QueryRunner } from 'typeorm';

// Whether ToolJet could last post its approval status on the branch's pull request: null when it went through,
// 'permission' when the git provider refused ToolJet's access, 'failed' otherwise. The status is posted after a review
// step returns, so this is how the review panel learns of a refusal.
export class AddReviewStatusErrorToWorkspaceBranches1796104901000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE organization_git_sync_branches ADD COLUMN IF NOT EXISTS review_status_error varchar(20) NULL DEFAULT NULL`
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE organization_git_sync_branches DROP COLUMN IF EXISTS review_status_error`);
  }
}
