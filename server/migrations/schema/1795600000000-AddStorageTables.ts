import { MigrationInterface, QueryRunner } from 'typeorm';

// Built-in file storage: per-workspace settings and buckets, file metadata, and the file bytes in a separate table so
// that listing never reads them. Keys to existing tables (organizations, app_environments, users) are added in the data
// phase by AddStorageForeignKeys1795600000001: adding them here would stop writes to those tables while old pods serve.
// Keys between these new tables stay inline.
// migration-lint: allow-destructive constraints are on tables created in this migration
export class AddStorageTables1795600000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS storage_settings (
        organization_id uuid PRIMARY KEY,
        quota_bytes bigint NULL,
        used_bytes bigint NOT NULL DEFAULT 0,
        updated_at timestamp NOT NULL DEFAULT now()
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS storage_buckets (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL,
        name varchar(63) NOT NULL,
        default_public boolean NOT NULL DEFAULT false,
        allowed_types text[] NOT NULL DEFAULT '{pdf,png,jpeg,gif,webp}',
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now(),
        CONSTRAINT uq_storage_buckets_org_name UNIQUE (organization_id, name)
      )
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS storage_objects (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id uuid NOT NULL,
        bucket_id uuid NOT NULL REFERENCES storage_buckets (id) ON DELETE CASCADE,
        environment_id uuid NOT NULL,
        key varchar(1024) NOT NULL,
        size bigint NOT NULL,
        content_type varchar(100) NOT NULL,
        is_public boolean NOT NULL DEFAULT false,
        public_token varchar(64) NULL,
        uploaded_by uuid NULL,
        created_at timestamp NOT NULL DEFAULT now(),
        updated_at timestamp NOT NULL DEFAULT now(),
        CONSTRAINT uq_storage_objects_bucket_env_key UNIQUE (bucket_id, environment_id, key),
        CONSTRAINT uq_storage_objects_public_token UNIQUE (public_token)
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS idx_storage_objects_prefix
      ON storage_objects (bucket_id, environment_id, key text_pattern_ops)
    `);
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS storage_object_blobs (
        object_id uuid PRIMARY KEY REFERENCES storage_objects (id) ON DELETE CASCADE,
        data bytea NOT NULL
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS storage_object_blobs');
    await queryRunner.query('DROP TABLE IF EXISTS storage_objects');
    await queryRunner.query('DROP TABLE IF EXISTS storage_buckets');
    await queryRunner.query('DROP TABLE IF EXISTS storage_settings');
  }
}
