import { MigrationInterface, QueryRunner } from 'typeorm';

// FKs to existing tables: data phase (AddStorageForeignKeys1795600000001); adding them here blocks writes to those tables.
// migration-lint: allow-destructive constraints are on tables created in this migration
// Files live in the workspace's own S3-compatible bucket; Postgres keeps the upload rules, the connection and
// which files are public.
export class AddStorageTables1795600000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS storage_settings (
        organization_id uuid PRIMARY KEY,
        allowed_types text[] NOT NULL DEFAULT '{pdf,png,jpeg,gif,webp,heic,avif,csv,txt,json,xlsx,docx,pptx,md}',
        max_file_bytes bigint NOT NULL DEFAULT 10485760,
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS storage_connections (
        organization_id uuid PRIMARY KEY,
        endpoint varchar(512) NULL,
        region varchar(64) NOT NULL,
        bucket varchar(255) NOT NULL,
        prefix varchar(512) NOT NULL DEFAULT '',
        access_key_id varchar(256) NOT NULL,
        secret_access_key text NOT NULL,
        force_path_style boolean NOT NULL DEFAULT false,
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS storage_public_files (
        organization_id uuid NOT NULL,
        key varchar(1024) NOT NULL,
        token varchar(64) NOT NULL,
        created_at timestamp NOT NULL DEFAULT now(),
        PRIMARY KEY (organization_id, key),
        CONSTRAINT uq_storage_public_files_token UNIQUE (token)
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS storage_public_files');
    await queryRunner.query('DROP TABLE IF EXISTS storage_connections');
    await queryRunner.query('DROP TABLE IF EXISTS storage_settings');
  }
}
