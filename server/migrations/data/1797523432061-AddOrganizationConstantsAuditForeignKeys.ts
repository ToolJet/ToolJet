import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'AddOrganizationConstantsAuditForeignKeys1797523432061';

const COLUMNS = ['created_by', 'updated_by'];

/**
 * Adds the created_by and updated_by keys to users in beforeCommit(): each one NOT VALID, then validated, so the
 * SHARE ROW EXCLUSIVE lock on users is taken last and held briefly. A column that already has a key is skipped, which
 * covers databases that ran AddCreatedByAndUpdatedByToOrganizationConstants1793874160728 with the keys inline, and a
 * rerun.
 */
export class AddOrganizationConstantsAuditForeignKeys1797523432061 implements DataMigration {
  public async up(): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] Organization constants audit foreign keys: deferred to before commit`);
  }

  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    for (const column of COLUMNS) {
      const [{ exists }] = await queryRunner.query(
        `SELECT EXISTS (
           SELECT 1 FROM pg_constraint c
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
           WHERE c.contype = 'f' AND c.conrelid = 'organization_constants'::regclass AND a.attname = $1
         ) AS "exists"`,
        [column]
      );
      if (exists) continue;
      const name = `FK_organization_constants_${column}`;
      await queryRunner.query(
        `ALTER TABLE organization_constants ADD CONSTRAINT "${name}" FOREIGN KEY (${column}) REFERENCES users (id) ON DELETE SET NULL NOT VALID`
      );
      // SHARE UPDATE EXCLUSIVE: blocks neither reads nor writes.
      await queryRunner.query(`ALTER TABLE organization_constants VALIDATE CONSTRAINT "${name}"`);
    }
    console.log(`${MIGRATION_NAME}: [SUCCESS] Organization constants audit foreign keys finished.`);
  }

  public async down(): Promise<void> {
    // Dropping the keys is done by AddCreatedByAndUpdatedByToOrganizationConstants1793874160728.down().
  }
}
