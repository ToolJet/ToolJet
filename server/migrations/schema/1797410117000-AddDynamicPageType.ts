import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds the `dynamic` nav item type. One `dynamic` page expands, in the menu, into the entries
 * of its `items` array: JSON, or a `{{ }}` expression such as `{{queries.getRegions.data}}`.
 * Saved as written, with names rather than ids, so copies and imports need no remapping.
 */
export class AddDynamicPageType1797410117000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TYPE "page_type_enum" ADD VALUE IF NOT EXISTS 'dynamic'`);
    await queryRunner.query(`ALTER TABLE "pages" ADD COLUMN IF NOT EXISTS "items" text`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "pages" DROP COLUMN IF EXISTS "items"`);
    // PostgreSQL cannot drop a value from an enum type, so 'dynamic' stays in page_type_enum.
  }
}
