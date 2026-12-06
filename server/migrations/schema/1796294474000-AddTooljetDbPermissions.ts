import { MigrationInterface, QueryRunner } from 'typeorm';

/** tjdb_crud stays until a later cleanup: the rollback image still reads it. */
export class AddTooljetDbPermissions1796294474000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "permission_groups"
      ADD COLUMN IF NOT EXISTS "tjdb_create" boolean NOT NULL DEFAULT false;
      ALTER TABLE "permission_groups"
      ADD COLUMN IF NOT EXISTS "tjdb_delete" boolean NOT NULL DEFAULT false;
    `);

    await queryRunner.query(`ALTER TYPE "public"."resource_type" ADD VALUE IF NOT EXISTS 'tooljet_db_table'`);

    // migration-lint: allow-destructive constraints belong to the new tables created here
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "tooljet_db_tables_group_permissions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "granular_permission_id" uuid NOT NULL,
        "can_edit" boolean NOT NULL DEFAULT false,
        "can_use" boolean NOT NULL DEFAULT false,
        "can_run_query" boolean NOT NULL DEFAULT true,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "tooljet_db_tables_group_permissions_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "fk_tooljet_db_tables_group_permissions_granular_permission_id"
          FOREIGN KEY ("granular_permission_id") REFERENCES "granular_permissions"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_tooljet_db_tables_group_permissions_granular_permission_id"
        ON "tooljet_db_tables_group_permissions" ("granular_permission_id")
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "group_tooljet_db_tables" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "tooljet_db_tables_group_permissions_id" uuid NOT NULL,
        "internal_table_id" uuid NOT NULL,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "group_tooljet_db_tables_pkey" PRIMARY KEY ("id"),
        CONSTRAINT "group_tooljet_db_tables_permission_table_unique"
          UNIQUE ("tooljet_db_tables_group_permissions_id", "internal_table_id"),
        CONSTRAINT "fk_group_tooljet_db_tables_permissions_id" FOREIGN KEY ("tooljet_db_tables_group_permissions_id")
          REFERENCES "tooljet_db_tables_group_permissions"("id") ON DELETE CASCADE,
        CONSTRAINT "fk_group_tooljet_db_tables_internal_table_id" FOREIGN KEY ("internal_table_id")
          REFERENCES "internal_tables"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_group_tooljet_db_tables_internal_table_id"
        ON "group_tooljet_db_tables" ("internal_table_id")
    `);

    // Null for tables created before this column; no backfill, nobody is their creator.
    await queryRunner.query(`ALTER TABLE "internal_tables" ADD COLUMN IF NOT EXISTS "created_by" uuid NULL`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Postgres cannot drop an enum value; 'tooljet_db_table' stays.
    await queryRunner.query(`
      ALTER TABLE "internal_tables" DROP COLUMN IF EXISTS "created_by";
      DROP TABLE IF EXISTS "group_tooljet_db_tables";
      DROP TABLE IF EXISTS "tooljet_db_tables_group_permissions";
      ALTER TABLE "permission_groups" DROP COLUMN IF EXISTS "tjdb_create";
      ALTER TABLE "permission_groups" DROP COLUMN IF EXISTS "tjdb_delete";
    `);
  }
}
