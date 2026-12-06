import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'BackfillTooljetDbPermissions1796294474100';
// Copied as literals: the group-permission constants can change after this ships.
const RESOURCE_TYPE = 'tooljet_db_table';
const PERMISSION_NAME = 'ToolJet Database';
const ROLES = ['admin', 'builder'];

export class BackfillTooljetDbPermissions1796294474100 implements DataMigration {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.copyLegacyFlag(queryRunner);
    await this.seedDefaultGroups(queryRunner);
  }

  // Groups with tjdb_crud get create and delete; skipped if either is already on.
  private async copyLegacyFlag(queryRunner: QueryRunner): Promise<void> {
    const [{ total }] = await queryRunner.query(
      `SELECT count(*)::int AS total FROM permission_groups
       WHERE tjdb_crud = true AND tjdb_create = false AND tjdb_delete = false`
    );
    console.log(`${MIGRATION_NAME}: [START] Copy ToolJet Database permission to create and delete: ${total}`);
    await queryRunner.query(
      `UPDATE permission_groups SET tjdb_create = true, tjdb_delete = true
       WHERE tjdb_crud = true AND tjdb_create = false AND tjdb_delete = false`
    );
    console.log(`${MIGRATION_NAME}: [PROGRESS] ${total}/${total} (100%)`);
    console.log(`${MIGRATION_NAME}: [SUCCESS] Copy ToolJet Database permission to create and delete finished.`);
  }

  private async seedDefaultGroups(queryRunner: QueryRunner): Promise<void> {
    const [{ total: seedTotal }] = await queryRunner.query(
      `SELECT count(*)::int AS total FROM permission_groups pg
       WHERE pg.type = 'default' AND pg.name = ANY($1)
         AND NOT EXISTS (SELECT 1 FROM granular_permissions gp WHERE gp.group_id = pg.id AND gp.type = $2)`,
      [ROLES, RESOURCE_TYPE]
    );
    console.log(`${MIGRATION_NAME}: [START] Seeding ToolJet Database permissions on default groups: ${seedTotal}`);

    const [{ seeded }] = await queryRunner.query(
      `
        WITH targets AS (
          SELECT pg.id FROM permission_groups pg
          WHERE pg.type = 'default' AND pg.name = ANY($1)
            AND NOT EXISTS (SELECT 1 FROM granular_permissions gp WHERE gp.group_id = pg.id AND gp.type = $2)
        ),
        new_granular AS (
          INSERT INTO granular_permissions (name, type, group_id, is_all)
          SELECT
            -- (name, group_id) is unique; an admin may already have used these names on the group.
            (
              SELECT candidate.name
              FROM (
                SELECT $3 AS name, 0 AS rank
                UNION ALL SELECT $3 || ' (all tables)', 1
                UNION ALL SELECT $3 || ' (all tables ' || n || ')', n FROM generate_series(2, 1000) n
              ) candidate
              WHERE NOT EXISTS (
                SELECT 1 FROM granular_permissions g WHERE g.group_id = targets.id AND g.name = candidate.name
              )
              ORDER BY candidate.rank
              LIMIT 1
            ),
            $2::resource_type, id, true
          FROM targets
          RETURNING id
        ),
        new_table_permissions AS (
          INSERT INTO tooljet_db_tables_group_permissions (granular_permission_id, can_edit, can_use, can_run_query)
          SELECT id, true, false, true FROM new_granular
        )
        SELECT count(*)::int AS seeded FROM targets
      `,
      [ROLES, RESOURCE_TYPE, PERMISSION_NAME]
    );
    console.log(`${MIGRATION_NAME}: [PROGRESS] ${seeded}/${seedTotal} (100%)`);

    // CreateDefaultGroupInExistingWorkspace1720352990850 adds the Admin row without its access row.
    const [{ repaired }] = await queryRunner.query(
      `
        WITH inserted AS (
          INSERT INTO tooljet_db_tables_group_permissions (granular_permission_id, can_edit, can_use, can_run_query)
          SELECT gp.id, true, false, true
          FROM granular_permissions gp
          JOIN permission_groups pg ON pg.id = gp.group_id
          WHERE gp.type = $2::resource_type AND pg.type = 'default' AND pg.name = ANY($1)
            AND NOT EXISTS (SELECT 1 FROM tooljet_db_tables_group_permissions t WHERE t.granular_permission_id = gp.id)
          RETURNING 1
        )
        SELECT count(*)::int AS repaired FROM inserted
      `,
      [ROLES, RESOURCE_TYPE]
    );
    console.log(
      `${MIGRATION_NAME}: [SUCCESS] Seeding ToolJet Database permissions finished. Seeded: ${seeded}, repaired: ${repaired}`
    );
  }

  public async down(): Promise<void> {
    // One-way: admins may have edited the copied flags and seeded rows; the schema migration's down() drops the columns and tables.
  }
}
