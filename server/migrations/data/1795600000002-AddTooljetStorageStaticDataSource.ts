import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'AddTooljetStorageStaticDataSource1795600000002';
const KIND = 'tooljetstorage';
const NAME = 'tooljetstoragedefault';
const BATCH_SIZE = 1000;

export class AddTooljetStorageStaticDataSource1795600000002 implements DataMigration {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const candidates: { id: string; has_branch: boolean; name_taken: boolean }[] = await queryRunner.query(
      `SELECT o.id,
         EXISTS (
           SELECT 1 FROM organization_git_sync_branches b WHERE b.organization_id = o.id AND b.is_default = true
         ) AS has_branch,
         EXISTS (
           SELECT 1 FROM data_source_versions dsv
             JOIN organization_git_sync_branches b ON b.id = dsv.branch_id AND b.is_default = true
            WHERE b.organization_id = o.id AND dsv.name = $2 AND dsv.is_active = true
         ) AS name_taken
       FROM organizations o
       WHERE NOT EXISTS (
         SELECT 1 FROM data_sources ds
         WHERE ds.organization_id = o.id AND ds.kind = $1 AND ds.type = 'static' AND ds.scope = 'global'
       )`,
      [KIND, NAME]
    );
    // Skipped rather than aborting the upgrade: a workspace without a default branch cannot get a data source
    // version, and one whose own data source already uses the name would break idx_unique_active_name_branch.
    const organizations = candidates.filter(({ id, has_branch, name_taken }) => {
      if (!has_branch) console.warn(`${MIGRATION_NAME}: [WARN] Skipping organization ${id}: no default branch`);
      else if (name_taken) console.warn(`${MIGRATION_NAME}: [WARN] Skipping organization ${id}: name ${NAME} in use`);
      return has_branch && !name_taken;
    });
    const total = organizations.length;
    console.log(`${MIGRATION_NAME}: [START] Add ${KIND} static data source: ${total}`);

    // One statement per batch, like AddLibraryStaticDataSource: the data phase is the write outage.
    for (let start = 0; start < total; start += BATCH_SIZE) {
      const batch = organizations.slice(start, start + BATCH_SIZE).map(({ id }) => id);
      await queryRunner.query(
        `WITH created AS (
           INSERT INTO data_sources (name, kind, type, scope, organization_id, created_at, updated_at)
           SELECT $2, $3, 'static', 'global', id, NOW(), NOW() FROM unnest($1::uuid[]) AS id
           RETURNING id, organization_id
         ), versions AS (
           INSERT INTO data_source_versions (data_source_id, name, is_active, branch_id, created_at, updated_at)
           SELECT DISTINCT ON (c.id) c.id, $2, true, b.id, NOW(), NOW()
             FROM created c
             JOIN organization_git_sync_branches b ON b.organization_id = c.organization_id AND b.is_default = true
            ORDER BY c.id, b.created_at
           RETURNING id, data_source_id
         )
         INSERT INTO data_source_version_options (data_source_version_id, environment_id, options, created_at, updated_at)
         SELECT v.id, e.id, '{}', NOW(), NOW()
           FROM versions v
           JOIN created c ON c.id = v.data_source_id
           JOIN app_environments e ON e.organization_id = c.organization_id`,
        [batch, NAME, KIND]
      );
      const done = start + batch.length;
      console.log(`${MIGRATION_NAME}: [PROGRESS] ${done}/${total} (${Math.round((done / total) * 100)}%)`);
    }
    console.log(`${MIGRATION_NAME}: [SUCCESS] Add ${KIND} static data source finished.`);
  }

  public async down(): Promise<void> {
    // Not reversed: app queries reference these rows, and data_queries cascades on delete, so removing them would
    // delete every Storage query in every app. After a rollback the previous editor lists the row, and running a query on it fails.
  }
}
