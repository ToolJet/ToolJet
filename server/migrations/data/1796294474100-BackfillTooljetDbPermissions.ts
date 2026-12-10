import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'BackfillTooljetDbPermissions1796294474100';
// Copied as literals: the group-permission constants can change after this ships.
const RESOURCE_TYPE = 'tooljet_db_table';
const PERMISSION_NAME = 'ToolJet Database';
// Keys from this release's new tables to existing tables, left out of the schema migration (see there).
const FOREIGN_KEYS = [
  {
    name: 'fk_tooljet_db_tables_group_permissions_granular_permission_id',
    table: 'tooljet_db_tables_group_permissions',
    column: 'granular_permission_id',
    references: 'granular_permissions',
  },
  {
    name: 'fk_group_tooljet_db_tables_internal_table_id',
    table: 'group_tooljet_db_tables',
    column: 'internal_table_id',
    references: 'internal_tables',
  },
];

export class BackfillTooljetDbPermissions1796294474100 implements DataMigration {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await this.copyLegacyFlag(queryRunner);
    await this.seedGroupsWithLegacyCrud(queryRunner);
  }

  // NOT VALID then VALIDATE keeps the write lock short. A key that exists (a database that ran the inline version) is skipped.
  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] ToolJet Database permission foreign keys: ${FOREIGN_KEYS.length}`);
    let done = 0;
    for (const { name, table, column, references } of FOREIGN_KEYS) {
      const [{ exists }] = await queryRunner.query(
        `SELECT EXISTS (
           SELECT 1 FROM pg_constraint c
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
           WHERE c.contype = 'f' AND c.conrelid = $1::regclass AND a.attname = $2
         ) AS "exists"`,
        [table, column]
      );
      if (!exists) {
        await queryRunner.query(
          `ALTER TABLE "${table}" ADD CONSTRAINT "${name}" FOREIGN KEY ("${column}") REFERENCES "${references}" ("id") ON DELETE CASCADE NOT VALID`
        );
        await queryRunner.query(`ALTER TABLE "${table}" VALIDATE CONSTRAINT "${name}"`);
      }
      done += 1;
      console.log(
        `${MIGRATION_NAME}: [PROGRESS] ${done}/${FOREIGN_KEYS.length} (${Math.round((done / FOREIGN_KEYS.length) * 100)}%)`
      );
    }
    console.log(`${MIGRATION_NAME}: [SUCCESS] ToolJet Database permission foreign keys finished.`);
  }

  // The old tjdb_crud master granted create + delete; skipped once either is set so a re-run keeps admin edits.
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

  // The old tjdb_crud master granted schema edit, so only groups that had it get Edit-all (no widening); admin always.
  private async seedGroupsWithLegacyCrud(queryRunner: QueryRunner): Promise<void> {
    const seedTargetWhere = `((pg.type = 'default' AND pg.name = 'admin') OR pg.tjdb_crud = true)`;
    const [{ total: seedTotal }] = await queryRunner.query(
      `SELECT count(*)::int AS total FROM permission_groups pg
       WHERE ${seedTargetWhere}
         AND NOT EXISTS (SELECT 1 FROM granular_permissions gp WHERE gp.group_id = pg.id AND gp.type = $1)`,
      [RESOURCE_TYPE]
    );
    console.log(
      `${MIGRATION_NAME}: [START] Seeding ToolJet Database permissions on groups with legacy CRUD: ${seedTotal}`
    );

    const [{ seeded }] = await queryRunner.query(
      `
        WITH targets AS (
          SELECT pg.id FROM permission_groups pg
          WHERE ${seedTargetWhere}
            AND NOT EXISTS (SELECT 1 FROM granular_permissions gp WHERE gp.group_id = pg.id AND gp.type = $1)
        ),
        new_granular AS (
          INSERT INTO granular_permissions (name, type, group_id, is_all)
          SELECT
            -- (name, group_id) is unique; an admin may already have used these names on the group.
            (
              SELECT candidate.name
              FROM (
                SELECT $2 AS name, 0 AS rank
                UNION ALL SELECT $2 || ' (all tables)', 1
                UNION ALL SELECT $2 || ' (all tables ' || n || ')', n FROM generate_series(2, 1000) n
              ) candidate
              WHERE NOT EXISTS (
                SELECT 1 FROM granular_permissions g WHERE g.group_id = targets.id AND g.name = candidate.name
              )
              ORDER BY candidate.rank
              LIMIT 1
            ),
            $1::resource_type, id, true
          FROM targets
          RETURNING id
        ),
        new_table_permissions AS (
          INSERT INTO tooljet_db_tables_group_permissions (granular_permission_id, can_edit, can_use, can_run_query)
          SELECT id, true, false, true FROM new_granular
        )
        SELECT count(*)::int AS seeded FROM targets
      `,
      [RESOURCE_TYPE, PERMISSION_NAME]
    );
    console.log(`${MIGRATION_NAME}: [PROGRESS] ${seeded}/${seedTotal} (100%)`);

    // Fill a granular row left without its access row (old admin seed 1720352990850, or a half-done run).
    const [{ repaired }] = await queryRunner.query(
      `
        WITH inserted AS (
          INSERT INTO tooljet_db_tables_group_permissions (granular_permission_id, can_edit, can_use, can_run_query)
          SELECT gp.id, true, false, true
          FROM granular_permissions gp
          JOIN permission_groups pg ON pg.id = gp.group_id
          WHERE gp.type = $1::resource_type AND ${seedTargetWhere}
            AND NOT EXISTS (SELECT 1 FROM tooljet_db_tables_group_permissions t WHERE t.granular_permission_id = gp.id)
          RETURNING 1
        )
        SELECT count(*)::int AS repaired FROM inserted
      `,
      [RESOURCE_TYPE]
    );
    console.log(
      `${MIGRATION_NAME}: [SUCCESS] Seeding ToolJet Database permissions finished. Seeded: ${seeded}, repaired: ${repaired}`
    );
  }

  public async down(): Promise<void> {
    // One-way: admins may have edited the copied flags and seeded rows; the schema migration's down() drops the columns and tables.
  }
}
