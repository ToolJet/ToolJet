import { MigrationInterface, QueryRunner } from 'typeorm';
import { withShortLock } from '../../src/migration-helpers/with-short-lock'; // migration-import-allowed: cleanup steps must go through the short-lock helpers
import { AddAppTestForeignKeys1796972068100 as AddKeys } from '../data/1796972068100-AddAppTestForeignKeys'; // migration-import-allowed: the keys this cleanup validates

/** Validates the NOT VALID keys AddAppTestForeignKeys1796972068100 added, after writes open again. */
export class ValidateAppTestForeignKeys1796972068200 implements MigrationInterface {
  transaction = false;
  // The first migration. Every database has it, so this cleanup is never held back.
  requires = 'MaybeCreateExtension1625814801415';

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const { table, column } of AddKeys.FOREIGN_KEYS) {
      const key = `fk_${table}_${column}`;
      await withShortLock(queryRunner, [
        `DO $$ BEGIN
           IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = '${key}' AND conrelid = '${table}'::regclass AND NOT convalidated) THEN
             ALTER TABLE ${table} VALIDATE CONSTRAINT ${key};
           END IF;
         END $$`,
      ]);
    }
  }

  public async down(): Promise<void> {
    // The keys stay. The down() of AddAppTestForeignKeys1796972068100 drops them.
  }
}
