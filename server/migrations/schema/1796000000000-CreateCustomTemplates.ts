import { MigrationInterface, QueryRunner } from 'typeorm';

// migration-lint: allow-destructive adds constraints and unique indexes on tables this migration creates

/**
 * Custom app templates: a template is a stored copy of an app's export bundle. The bundle lives in its own table so
 * listing templates never reads definitions that can reach about 1 MB.
 */
export class CreateCustomTemplates1796000000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS custom_templates (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        name varchar(90) NOT NULL,
        handle varchar NOT NULL,
        description text,
        category varchar,
        visibility varchar NOT NULL DEFAULT 'workspace' CHECK (visibility IN ('workspace', 'instance')),
        organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        created_by uuid REFERENCES users(id) ON DELETE SET NULL,
        updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
        source_app_id uuid REFERENCES apps(id) ON DELETE SET NULL,
        source_version_id uuid,
        tooljet_version varchar NOT NULL,
        metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
        thumbnail text,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS custom_template_definitions (
        template_id uuid PRIMARY KEY REFERENCES custom_templates(id) ON DELETE CASCADE,
        definition jsonb NOT NULL
      )
    `);

    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS custom_templates_org_visibility_idx ON custom_templates (organization_id, visibility)`
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS custom_templates_visibility_idx ON custom_templates (visibility)`
    );
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS custom_templates_workspace_handle_uq
      ON custom_templates (organization_id, handle) WHERE visibility = 'workspace'
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS custom_templates_instance_handle_uq
      ON custom_templates (handle) WHERE visibility = 'instance'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS custom_template_definitions`);
    await queryRunner.query(`DROP TABLE IF EXISTS custom_templates`);
  }
}
