import { MigrationInterface, QueryRunner } from 'typeorm';

// A workspace's App tests setting: whether Build with tests is offered, and whether Publish anyway may override failing
// tests. No row means the default: off in every edition, with override allowed.
// Foreign keys: AddAppTestForeignKeys1796972068100 (data phase).
export class CreateAppTestPolicies1795777685305 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS app_test_policies (
        organization_id uuid PRIMARY KEY,
        enabled boolean NOT NULL,
        allow_override boolean NOT NULL DEFAULT true,
        max_attempts integer NOT NULL DEFAULT 3,
        updated_by uuid,
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS app_test_policies');
  }
}
