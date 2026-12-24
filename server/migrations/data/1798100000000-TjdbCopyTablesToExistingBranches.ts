import { tooljetDbOrmconfig } from 'ormconfig'; // migration-import-allowed: opens the ToolJet Database connection
import { DataSource, QueryRunner } from 'typeorm';
import { v5 as uuidv5 } from 'uuid';
import { DataMigration } from '../../src/migration-helpers/migration-mode'; // migration-import-allowed: the data-migration contract
import { getImportPath, TOOLJET_EDITIONS } from '@modules/app/constants'; // migration-import-allowed: resolves the edition-specific helper
import { getTooljetEdition } from '@helpers/utils.helper'; // migration-import-allowed: git branches are not in the community edition
import { MigrationProgress } from '@helpers/migration.helper'; // migration-import-allowed: required progress logging
import { findTenantSchema } from '@helpers/tooljet_db.helper'; // migration-import-allowed: resolves the workspace's TJDB schema

const MIGRATION_NAME = 'TjdbCopyTablesToExistingBranches1798100000000';

// Spelled out: the community edition builds without the file it comes from.
type CopyResult = { failures: { tableName: string; message: string }[] };

const connectTjdb = async (name: string) => {
  const connection = new DataSource({ ...tooljetDbOrmconfig, name } as any);
  await connection.initialize();
  const runner = connection.createQueryRunner();
  await runner.connect();
  const close = async () => {
    await runner.release();
    await connection.destroy();
  };
  return { runner, close };
};

/**
 * Creating a git branch now brings its own ToolJet Database tables. This gives the branches already in use the same:
 * an empty development copy of each default branch table, without replaying anyone's SQL. A branch nobody created
 * or used is left alone; its first pull makes the tables.
 *
 * ToolJet Database commits per branch, ahead of the run's transaction. A rerun replaces what a rolled back run left.
 */
export class TjdbCopyTablesToExistingBranches1798100000000 implements DataMigration {
  public async up(queryRunner: QueryRunner): Promise<void> {
    if (getTooljetEdition() === TOOLJET_EDITIONS.CE) return;

    const branches: { id: string; organization_id: string }[] = await queryRunner.query(
      `SELECT b.id, b.organization_id FROM organization_git_sync_branches b
        WHERE NOT b.is_default
          AND (b.created_by IS NOT NULL OR EXISTS (SELECT 1 FROM app_versions v WHERE v.branch_id = b.id))
        ORDER BY b.organization_id, b.id`
    );
    console.log(`${MIGRATION_NAME}: [START] Copying tables to existing branches: ${branches.length}`);
    if (!branches.length) return;

    const { cloneDefaultTablesToBranch } = await import(
      `${await getImportPath(true)}/tooljet-db/services/branch-tables`
    );
    const progress = new MigrationProgress(MIGRATION_NAME, branches.length);
    const tjdb = await connectTjdb(`${MIGRATION_NAME}Tjdb`);
    try {
      for (const { id: branchId, organization_id: organizationId } of branches) {
        const where = `workspace=${organizationId} branch=${branchId}`;
        let complete = false;
        try {
          // A savepoint per branch. No attach locks: nothing else adds tables during an upgrade.
          const { failures }: CopyResult = await queryRunner.manager.transaction((manager) =>
            cloneDefaultTablesToBranch(manager, tjdb.runner.manager, organizationId, branchId, new Set(), [], false)
          );
          for (const { tableName, message } of failures) {
            console.warn(`${MIGRATION_NAME}: ${where} table=${tableName} not copied: ${message}`);
          }
          complete = !failures.length;
        } catch (error) {
          // Throws, failing the run, when the connection is what broke.
          await tjdb.runner.query('SELECT 1');
          console.warn(`${MIGRATION_NAME}: ${where} no tables copied: ${(error as Error).message}`);
        }
        // The next pull of a branch without this copies what it is missing.
        if (!complete) {
          await queryRunner.query(`UPDATE organization_git_sync_branches SET last_synced_commit = NULL WHERE id = $1`, [
            branchId,
          ]);
        }
        progress.show();
      }
    } finally {
      await tjdb.close();
    }
    console.log(`${MIGRATION_NAME}: [SUCCESS] Copying tables to existing branches finished.`);
  }

  /**
   * Removes the copies, told apart by their id, which is derived from the table and the branch. Rows added to them
   * since are lost, and so are the copies of branches created since: they carry the same kind of id.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    const relations: { id: string; internal_table_id: string; branch_id: string; organization_id: string }[] =
      await queryRunner.query(
        `SELECT r.id, r.internal_table_id, r.branch_id, it.organization_id
           FROM internal_table_relations r
           JOIN internal_tables it ON it.id = r.internal_table_id`
      );
    const copies = relations.filter(
      (relation) => relation.id === uuidv5(relation.internal_table_id, relation.branch_id)
    );
    if (!copies.length) return;
    await queryRunner.query(`DELETE FROM internal_table_relations WHERE id = ANY($1::uuid[])`, [
      copies.map((copy) => copy.id),
    ]);

    // Dropped last, on their own connection, so a failed app database write drops nothing.
    const tjdb = await connectTjdb(`${MIGRATION_NAME}TjdbDown`);
    try {
      for (const copy of copies) {
        const schema = findTenantSchema(copy.organization_id);
        await tjdb.runner.query(`DROP TABLE IF EXISTS "${schema}"."${copy.id}" CASCADE`);
      }
    } finally {
      await tjdb.close();
    }
  }
}
