/**
 * Reference is real createDefaultGroups output, so the backfills can't drift from it.
 *
 * @group platform
 */
import { INestApplication } from '@nestjs/common';
import { QueryRunner } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { initTestApp, closeTestApp, getDefaultDataSource } from 'test-helper';
import { Organization } from '@entities/organization.entity';
import { GroupPermissions } from '@entities/group_permissions.entity';
import { GroupPermissionsUtilService } from '@modules/group-permissions/util.service';
import { GROUP_PERMISSIONS_TYPE } from '@modules/group-permissions/constants';
import { BackfillTooljetDbPermissions1796294474100 } from '@migrations/data/1796294474100-BackfillTooljetDbPermissions';

describe('ToolJet Database permission backfills', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  async function runUp(migration: { up(queryRunner: QueryRunner): Promise<void> }) {
    const queryRunner: QueryRunner = getDefaultDataSource().createQueryRunner();
    try {
      await migration.up(queryRunner);
    } finally {
      await queryRunner.release();
    }
  }

  describe('Create and Delete copied from the old permission', () => {
    async function workspaceBeforeSplit(): Promise<string> {
      const manager = getDefaultDataSource().manager;
      const slug = `tjdb-split-${uuidv4().slice(0, 8)}`;
      const workspace = await manager.save(manager.create(Organization, { name: slug, slug }));
      await app.get(GroupPermissionsUtilService).createDefaultGroups(workspace.id);
      for (const [name, tjdbCRUD] of [
        ['with-tables', true],
        ['without-tables', false],
      ] as const) {
        await manager.save(
          manager.create(GroupPermissions, {
            organizationId: workspace.id,
            name,
            type: GROUP_PERMISSIONS_TYPE.CUSTOM_GROUP,
            tjdbCRUD,
          })
        );
      }
      await manager.query(
        `UPDATE permission_groups SET tjdb_create = false, tjdb_delete = false WHERE organization_id = $1`,
        [workspace.id]
      );
      return workspace.id;
    }

    async function flagsOf(workspaceId: string) {
      const rows = await getDefaultDataSource().query(
        `SELECT name, tjdb_create, tjdb_delete FROM permission_groups WHERE organization_id = $1 ORDER BY name`,
        [workspaceId]
      );
      return Object.fromEntries(rows.map((r) => [r.name, { create: r.tjdb_create, delete: r.tjdb_delete }]));
    }

    const runMigration = () => runUp(new BackfillTooljetDbPermissions1796294474100());

    it('should give Create and Delete to every group that had the old permission, and nothing to the rest', async () => {
      const workspaceId = await workspaceBeforeSplit();

      await runMigration();

      expect(await flagsOf(workspaceId)).toEqual({
        admin: { create: true, delete: true },
        builder: { create: true, delete: true },
        'end-user': { create: false, delete: false },
        'with-tables': { create: true, delete: true },
        'without-tables': { create: false, delete: false },
      });
    });

    it('should keep an admin change made after the first run when it runs again', async () => {
      const workspaceId = await workspaceBeforeSplit();
      await runMigration();
      await getDefaultDataSource().query(
        `UPDATE permission_groups SET tjdb_delete = false WHERE organization_id = $1 AND name = 'builder'`,
        [workspaceId]
      );

      await runMigration();

      expect((await flagsOf(workspaceId)).builder).toEqual({ create: true, delete: false });
    });
  });

  describe('Edit on all tables for default Admin and Builder groups', () => {
    async function newWorkspace(): Promise<string> {
      const manager = getDefaultDataSource().manager;
      const slug = `tjdb-defaults-${uuidv4().slice(0, 8)}`;
      const workspace = await manager.save(manager.create(Organization, { name: slug, slug }));
      await app.get(GroupPermissionsUtilService).createDefaultGroups(workspace.id);
      await manager.save(
        manager.create(GroupPermissions, {
          organizationId: workspace.id,
          name: 'custom-team',
          type: GROUP_PERMISSIONS_TYPE.CUSTOM_GROUP,
        })
      );
      return workspace.id;
    }

    async function workspaceBeforeRow(): Promise<string> {
      const workspaceId = await newWorkspace();
      await getDefaultDataSource().query(
        `DELETE FROM granular_permissions gp USING permission_groups pg
         WHERE gp.group_id = pg.id AND pg.organization_id = $1 AND gp.type = 'tooljet_db_table'`,
        [workspaceId]
      );
      return workspaceId;
    }

    async function tooljetDbRowsOf(workspaceId: string) {
      const rows = await getDefaultDataSource().query(
        `SELECT pg.name AS group_name, gp.name, gp.is_all, t.can_edit, t.can_use, t.can_run_query
         FROM permission_groups pg
         JOIN granular_permissions gp ON gp.group_id = pg.id AND gp.type = 'tooljet_db_table'
         LEFT JOIN tooljet_db_tables_group_permissions t ON t.granular_permission_id = gp.id
         WHERE pg.organization_id = $1
         ORDER BY pg.name`,
        [workspaceId]
      );
      return Object.fromEntries(rows.map(({ group_name, ...row }) => [group_name, row]));
    }

    const runBackfill = () => runUp(new BackfillTooljetDbPermissions1796294474100());

    const EDIT_ALL_TABLES = {
      name: 'ToolJet Database',
      is_all: true,
      can_edit: true,
      can_use: false,
      can_run_query: true,
    };

    it('should give admin and builder Edit on all tables in a new workspace', async () => {
      const workspaceId = await newWorkspace();

      expect(await tooljetDbRowsOf(workspaceId)).toEqual({ admin: EDIT_ALL_TABLES, builder: EDIT_ALL_TABLES });
    });

    it('should give an existing workspace the same rows as a new one', async () => {
      const reference = await tooljetDbRowsOf(await newWorkspace());
      const workspaceId = await workspaceBeforeRow();

      await runBackfill();

      expect(await tooljetDbRowsOf(workspaceId)).toEqual(reference);
    });

    it('should use another name when the builder group already has a permission called "ToolJet Database"', async () => {
      const workspaceId = await workspaceBeforeRow();
      await getDefaultDataSource().query(
        `INSERT INTO granular_permissions (name, type, group_id, is_all)
         SELECT 'ToolJet Database', 'app', pg.id, true FROM permission_groups pg
         WHERE pg.organization_id = $1 AND pg.name = 'builder'`,
        [workspaceId]
      );

      await runBackfill();

      expect((await tooljetDbRowsOf(workspaceId)).builder).toEqual({
        ...EDIT_ALL_TABLES,
        name: 'ToolJet Database (all tables)',
      });
    });

    it('should pick a free name when both "ToolJet Database" and its fallback are taken', async () => {
      const workspaceId = await workspaceBeforeRow();
      await getDefaultDataSource().query(
        `INSERT INTO granular_permissions (name, type, group_id, is_all)
         SELECT n, 'app', pg.id, true FROM permission_groups pg,
           unnest(ARRAY['ToolJet Database', 'ToolJet Database (all tables)']) n
         WHERE pg.organization_id = $1 AND pg.name = 'builder'`,
        [workspaceId]
      );

      await runBackfill();

      expect((await tooljetDbRowsOf(workspaceId)).builder).toEqual({
        ...EDIT_ALL_TABLES,
        name: 'ToolJet Database (all tables 2)',
      });
    });

    it('should fill in Edit on all tables when an older migration left the admin row without its access', async () => {
      const workspaceId = await workspaceBeforeRow();
      await getDefaultDataSource().query(
        `INSERT INTO granular_permissions (name, type, group_id, is_all)
         SELECT 'ToolJet Database', 'tooljet_db_table', pg.id, true FROM permission_groups pg
         WHERE pg.organization_id = $1 AND pg.name = 'admin'`,
        [workspaceId]
      );

      await runBackfill();

      expect((await tooljetDbRowsOf(workspaceId)).admin).toEqual(EDIT_ALL_TABLES);
    });

    it('should keep an admin change and add no second row when it runs again', async () => {
      const workspaceId = await workspaceBeforeRow();
      await runBackfill();
      await getDefaultDataSource().query(
        `UPDATE tooljet_db_tables_group_permissions t SET can_edit = false, can_use = true
         FROM granular_permissions gp JOIN permission_groups pg ON pg.id = gp.group_id
         WHERE t.granular_permission_id = gp.id AND pg.organization_id = $1 AND pg.name = 'builder'`,
        [workspaceId]
      );

      await runBackfill();

      expect((await tooljetDbRowsOf(workspaceId)).builder).toEqual({
        ...EDIT_ALL_TABLES,
        can_edit: false,
        can_use: true,
      });
    });

    it('should give a custom group that had the old CRUD permission Edit on all tables', async () => {
      const workspaceId = await workspaceBeforeRow();
      await getDefaultDataSource().query(
        `UPDATE permission_groups SET tjdb_crud = true WHERE organization_id = $1 AND name = 'custom-team'`,
        [workspaceId]
      );

      await runBackfill();

      expect((await tooljetDbRowsOf(workspaceId))['custom-team']).toEqual(EDIT_ALL_TABLES);
    });

    it('should give no Edit row to a builder whose old CRUD permission was turned off', async () => {
      const workspaceId = await workspaceBeforeRow();
      await getDefaultDataSource().query(
        `UPDATE permission_groups SET tjdb_crud = false WHERE organization_id = $1 AND name = 'builder'`,
        [workspaceId]
      );

      await runBackfill();

      const rows = await tooljetDbRowsOf(workspaceId);
      expect(rows).not.toHaveProperty('builder');
      expect(rows.admin).toEqual(EDIT_ALL_TABLES);
    });
  });
});
