// migration-lint: allow-destructive drops the CASCADE FK on internal_table_migrations.branch_id so a migration authored on a deleted branch survives as history; catalog-only
import { MigrationInterface, QueryRunner } from 'typeorm';

// The replacement SET NULL FK is added and validated in `TjdbBackfillMigrationCoRelationId1796633971384` beforeCommit(),
// since adding an FK takes SHARE ROW EXCLUSIVE on both tables, which the schema phase may not hold.
export class TjdbMigrationBranchFkSetNull1796633971073 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE internal_table_migrations ALTER COLUMN branch_id DROP NOT NULL`);
    // The existing FK has a TypeORM-generated name (FK_<hash>), so look it up.
    await queryRunner.query(`
      DO $$
      DECLARE fk_name text;
      BEGIN
        FOR fk_name IN
          SELECT c.conname FROM pg_constraint c
          WHERE c.contype = 'f'
            AND c.conrelid = 'internal_table_migrations'::regclass
            AND c.confrelid = 'organization_git_sync_branches'::regclass
            AND c.conname <> 'fk_internal_table_migrations_branch'
            AND c.conkey = ARRAY[(SELECT attnum FROM pg_attribute
                                  WHERE attrelid = 'internal_table_migrations'::regclass AND attname = 'branch_id')]
        LOOP
          EXECUTE format('ALTER TABLE internal_table_migrations DROP CONSTRAINT %I', fk_name);
        END LOOP;
      END $$
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE contype = 'f'
            AND conrelid = 'internal_table_migrations'::regclass
            AND conkey = ARRAY[(SELECT attnum FROM pg_attribute
                                WHERE attrelid = 'internal_table_migrations'::regclass AND attname = 'branch_id')]
        ) THEN
          ALTER TABLE internal_table_migrations
            ADD CONSTRAINT fk_internal_table_migrations_branch_cascade
            FOREIGN KEY (branch_id) REFERENCES organization_git_sync_branches(id) ON DELETE CASCADE NOT VALID;
        END IF;
      END $$
    `);
    // NOT NULL is not restored: rows may already have a NULL branch_id.
  }
}
