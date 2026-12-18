/**
 * Groups that can edit modules, directly or through module folders, keep promoting and releasing them
 * after the module Promote and Release flags arrive.
 *
 * @group platform
 */
import { INestApplication } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { initTestApp, closeTestApp, getDefaultDataSource } from 'test-helper';
import { Organization } from '@entities/organization.entity';
import { BackfillModulePromoteReleaseForModuleEditors1797514771000 } from '@migrations/data/1797514771000-BackfillModulePromoteReleaseForModuleEditors';

describe('Module promote and release backfill', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  async function customGroup(workspaceId: string): Promise<string> {
    const [{ id }] = await getDefaultDataSource().query(
      `INSERT INTO permission_groups (organization_id, name, type) VALUES ($1, $2, 'custom') RETURNING id`,
      [workspaceId, `group-${uuidv4().slice(0, 8)}`]
    );
    return id;
  }

  async function grantModuleFolder(groupId: string, flags: { canEditApps: boolean; canEditFolder: boolean }) {
    const [{ id }] = await getDefaultDataSource().query(
      `INSERT INTO granular_permissions (group_id, name, type, is_all) VALUES ($1, 'Modules folders', 'module_folder', true) RETURNING id`,
      [groupId]
    );
    await getDefaultDataSource().query(
      `INSERT INTO folders_group_permissions (granular_permission_id, can_edit_apps, can_edit_folder, can_view_apps)
       VALUES ($1, $2, $3, true)`,
      [id, flags.canEditApps, flags.canEditFolder]
    );
  }

  async function flagsOf(groupId: string) {
    const [row] = await getDefaultDataSource().query(
      `SELECT module_promote, module_release FROM permission_groups WHERE id = $1`,
      [groupId]
    );
    return row;
  }

  async function runBackfill() {
    const queryRunner = getDefaultDataSource().createQueryRunner();
    await queryRunner.connect();
    try {
      await new BackfillModulePromoteReleaseForModuleEditors1797514771000().up(queryRunner);
    } finally {
      await queryRunner.release();
    }
  }

  it('should enable the flags for groups with Edit on module folders only, and not for view-only ones', async () => {
    const slug = `module-backfill-${uuidv4().slice(0, 8)}`;
    const ds = getDefaultDataSource();
    const workspace = await ds.manager.save(ds.manager.create(Organization, { name: slug, slug }));
    const editsModules = await customGroup(workspace.id);
    const editsFolder = await customGroup(workspace.id);
    const viewsOnly = await customGroup(workspace.id);
    await grantModuleFolder(editsModules, { canEditApps: true, canEditFolder: false });
    await grantModuleFolder(editsFolder, { canEditApps: false, canEditFolder: true });
    await grantModuleFolder(viewsOnly, { canEditApps: false, canEditFolder: false });

    await runBackfill();

    expect(await flagsOf(editsModules)).toEqual({ module_promote: true, module_release: true });
    expect(await flagsOf(editsFolder)).toEqual({ module_promote: true, module_release: true });
    expect(await flagsOf(viewsOnly)).toEqual({ module_promote: false, module_release: false });
  });
});
