import { MigrationInterface, QueryRunner } from 'typeorm';
import { setNotNull, withShortLock } from '../../src/migration-helpers/with-short-lock'; // migration-import-allowed: short-lock DDL steps

export class TjdbMigrationCoRelationIdNotNull1796633971678 implements MigrationInterface {
  transaction = false;
  requires = 'TjdbBackfillMigrationCoRelationId1796633971384';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await setNotNull(queryRunner, 'internal_table_migrations', 'co_relation_id');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await withShortLock(queryRunner, [`ALTER TABLE internal_table_migrations ALTER COLUMN co_relation_id DROP NOT NULL`]);
  }
}
