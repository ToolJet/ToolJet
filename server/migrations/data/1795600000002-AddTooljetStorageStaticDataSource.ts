import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'AddTooljetStorageStaticDataSource1795600000002';
const KIND = 'tooljetstorage';
const NAME = 'tooljetstoragedefault';

/**
 * Gives every workspace the built-in static `tooljetstorage` data source that new workspaces get at creation
 * (`createDefaultDataSource` + `createDataSourceInAllEnvironments`): the data source row, one version on the
 * workspace's default branch, and one options row per environment. A workspace that already has the row is skipped,
 * so a rerun adds nothing.
 */
export class AddTooljetStorageStaticDataSource1795600000002 implements DataMigration {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const candidates: { id: string; branch_id: string | null }[] = await queryRunner.query(
      `SELECT o.id,
         (SELECT b.id FROM organization_git_sync_branches b WHERE b.organization_id = o.id AND b.is_default = true LIMIT 1) AS branch_id
       FROM organizations o
       WHERE NOT EXISTS (
         SELECT 1 FROM data_sources ds
         WHERE ds.organization_id = o.id AND ds.kind = $1 AND ds.type = 'static' AND ds.scope = 'global'
       )`,
      [KIND]
    );
    // A workspace without a default branch cannot get a data source version; skip it rather than abort the upgrade.
    const organizations = candidates.filter(({ id, branch_id }) => {
      if (!branch_id) console.warn(`${MIGRATION_NAME}: [WARN] Skipping organization ${id}: no default branch`);
      return !!branch_id;
    });
    const total = organizations.length;
    console.log(`${MIGRATION_NAME}: [START] Add ${KIND} static data source: ${total}`);

    let done = 0;
    for (const { id: organizationId, branch_id: branchId } of organizations) {
      const [{ id: dataSourceId }] = await queryRunner.query(
        `INSERT INTO data_sources (name, kind, type, scope, organization_id, created_at, updated_at)
         VALUES ($1, $2, 'static', 'global', $3, NOW(), NOW())
         RETURNING id`,
        [NAME, KIND, organizationId]
      );
      const [{ id: versionId }] = await queryRunner.query(
        `INSERT INTO data_source_versions (data_source_id, name, is_active, branch_id, created_at, updated_at)
         VALUES ($1, $2, true, $3, NOW(), NOW())
         RETURNING id`,
        [dataSourceId, NAME, branchId]
      );
      await queryRunner.query(
        `INSERT INTO data_source_version_options (data_source_version_id, environment_id, options, created_at, updated_at)
         SELECT $1, e.id, '{}', NOW(), NOW() FROM app_environments e WHERE e.organization_id = $2`,
        [versionId, organizationId]
      );
      done++;
      if (done % 100 === 0 || done === total) {
        console.log(`${MIGRATION_NAME}: [PROGRESS] ${done}/${total} (${Math.round((done / total) * 100)}%)`);
      }
    }
    console.log(`${MIGRATION_NAME}: [SUCCESS] Add ${KIND} static data source finished.`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Versions and options go with the data source (ON DELETE CASCADE). This also removes the row of workspaces
    // created after up() ran, since both are the same static row. Nothing references it before query execution ships.
    await queryRunner.query(
      `DELETE FROM data_sources WHERE kind = $1 AND name = $2 AND type = 'static' AND scope = 'global'`,
      [KIND, NAME]
    );
  }
}
