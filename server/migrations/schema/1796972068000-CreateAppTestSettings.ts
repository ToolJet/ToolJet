import { MigrationInterface, QueryRunner } from 'typeorm';

// An app's Build with tests choice. No row means on when the app already has tests, off when it has none.
// Foreign keys: AddAppTestForeignKeys1796972068100 (data phase).
export class CreateAppTestSettings1796972068000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS app_test_settings (
        app_id uuid PRIMARY KEY,
        build_with_tests boolean NOT NULL,
        updated_by uuid,
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS app_test_settings');
  }
}
