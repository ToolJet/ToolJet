import { MigrationInterface, QueryRunner } from 'typeorm';

// The foreign keys to users are added in the data phase (AddOrganizationConstantsAuditForeignKeys): adding one here
// would lock users while old pods serve.
export class AddCreatedByAndUpdatedByToOrganizationConstants1793874160728 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "organization_constants" ADD COLUMN IF NOT EXISTS "created_by" uuid`);
    await queryRunner.query(`ALTER TABLE "organization_constants" ADD COLUMN IF NOT EXISTS "updated_by" uuid`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "organization_constants" DROP CONSTRAINT IF EXISTS "FK_organization_constants_updated_by"`
    );
    await queryRunner.query(
      `ALTER TABLE "organization_constants" DROP CONSTRAINT IF EXISTS "FK_organization_constants_created_by"`
    );
    await queryRunner.query(`ALTER TABLE "organization_constants" DROP COLUMN IF EXISTS "updated_by"`);
    await queryRunner.query(`ALTER TABLE "organization_constants" DROP COLUMN IF EXISTS "created_by"`);
  }
}
