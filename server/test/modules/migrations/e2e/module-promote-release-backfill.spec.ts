/**
 * Groups that can edit modules or workflows, directly or through their folders, keep promoting and
 * releasing them after the module and workflow Promote and Release flags arrive.
 *
 * @group platform
 */
import { INestApplication } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { initTestApp, closeTestApp, getDefaultDataSource } from 'test-helper';
import { Organization } from '@entities/organization.entity';
import { BackfillModulePromoteReleaseForModuleEditors1797514771000 } from '@migrations/data/1797514771000-BackfillModulePromoteReleaseForModuleEditors';
import { BackfillWorkflowPromoteReleaseForWorkflowEditors1797836201000 } from '@migrations/data/1797836201000-BackfillWorkflowPromoteReleaseForWorkflowEditors';
import { GrantAllEnvironmentsToExistingWorkflowPermissions1797836202000 } from '@migrations/data/1797836202000-GrantAllEnvironmentsToExistingWorkflowPermissions';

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

describe('Workflow promote and release backfill', () => {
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

  async function grantWorkflows(groupId: string, flags: { canEdit: boolean }) {
    const [{ id }] = await getDefaultDataSource().query(
      `INSERT INTO granular_permissions (group_id, name, type, is_all) VALUES ($1, 'Workflows', 'workflow', true) RETURNING id`,
      [groupId]
    );
    await getDefaultDataSource().query(
      `INSERT INTO apps_group_permissions (granular_permission_id, app_type, can_edit, can_view) VALUES ($1, 'workflow', $2, true)`,
      [id, flags.canEdit]
    );
  }

  async function grantWorkflowFolder(groupId: string, flags: { canEditApps: boolean; canEditFolder: boolean }) {
    const [{ id }] = await getDefaultDataSource().query(
      `INSERT INTO granular_permissions (group_id, name, type, is_all) VALUES ($1, 'Workflow folders', 'workflow_folder', true) RETURNING id`,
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
      `SELECT workflow_promote, workflow_release FROM permission_groups WHERE id = $1`,
      [groupId]
    );
    return row;
  }

  async function runBackfill() {
    const queryRunner = getDefaultDataSource().createQueryRunner();
    await queryRunner.connect();
    try {
      await new BackfillWorkflowPromoteReleaseForWorkflowEditors1797836201000().up(queryRunner);
    } finally {
      await queryRunner.release();
    }
  }

  it('should enable the flags for workflow editors and workflow folder editors, and not for execute-only ones', async () => {
    const slug = `workflow-backfill-${uuidv4().slice(0, 8)}`;
    const ds = getDefaultDataSource();
    const workspace = await ds.manager.save(ds.manager.create(Organization, { name: slug, slug }));
    const editsWorkflows = await customGroup(workspace.id);
    const executesOnly = await customGroup(workspace.id);
    const editsFolderApps = await customGroup(workspace.id);
    const editsFolder = await customGroup(workspace.id);
    const viewsFolderOnly = await customGroup(workspace.id);
    await grantWorkflows(editsWorkflows, { canEdit: true });
    await grantWorkflows(executesOnly, { canEdit: false });
    await grantWorkflowFolder(editsFolderApps, { canEditApps: true, canEditFolder: false });
    await grantWorkflowFolder(editsFolder, { canEditApps: false, canEditFolder: true });
    await grantWorkflowFolder(viewsFolderOnly, { canEditApps: false, canEditFolder: false });

    await runBackfill();

    const on = { workflow_promote: true, workflow_release: true };
    const off = { workflow_promote: false, workflow_release: false };
    expect(await flagsOf(editsWorkflows)).toEqual(on);
    expect(await flagsOf(executesOnly)).toEqual(off);
    expect(await flagsOf(editsFolderApps)).toEqual(on);
    expect(await flagsOf(editsFolder)).toEqual(on);
    expect(await flagsOf(viewsFolderOnly)).toEqual(off);
  });
});

describe('Workflow environment access backfill', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  // Development only, like rows the old picker saved.
  async function developmentOnlyPermission(workspaceId: string, type: 'workflow' | 'app'): Promise<string> {
    const ds = getDefaultDataSource();
    const [{ id: groupId }] = await ds.query(
      `INSERT INTO permission_groups (organization_id, name, type) VALUES ($1, $2, 'custom') RETURNING id`,
      [workspaceId, `group-${uuidv4().slice(0, 8)}`]
    );
    const [{ id: granularId }] = await ds.query(
      `INSERT INTO granular_permissions (group_id, name, type, is_all) VALUES ($1, $2, $3, true) RETURNING id`,
      [groupId, type, type]
    );
    const [{ id }] = await ds.query(
      `INSERT INTO apps_group_permissions (granular_permission_id, app_type, can_edit, can_view,
         can_access_development, can_access_staging, can_access_production, can_access_released)
       VALUES ($1, $2, false, true, true, false, false, false) RETURNING id`,
      [granularId, type === 'workflow' ? 'workflow' : 'front-end']
    );
    return id;
  }

  async function environmentsOf(id: string) {
    const [row] = await getDefaultDataSource().query(
      `SELECT can_access_development, can_access_staging, can_access_production, can_access_released
         FROM apps_group_permissions WHERE id = $1`,
      [id]
    );
    return row;
  }

  it('should give existing workflow permissions every environment and leave app permissions as they are', async () => {
    const slug = `workflow-env-backfill-${uuidv4().slice(0, 8)}`;
    const ds = getDefaultDataSource();
    const workspace = await ds.manager.save(ds.manager.create(Organization, { name: slug, slug }));
    const workflowPermission = await developmentOnlyPermission(workspace.id, 'workflow');
    const appPermission = await developmentOnlyPermission(workspace.id, 'app');

    const queryRunner = ds.createQueryRunner();
    await queryRunner.connect();
    try {
      await new GrantAllEnvironmentsToExistingWorkflowPermissions1797836202000().up(queryRunner);
    } finally {
      await queryRunner.release();
    }

    expect(await environmentsOf(workflowPermission)).toEqual({
      can_access_development: true,
      can_access_staging: true,
      can_access_production: true,
      can_access_released: true,
    });
    expect(await environmentsOf(appPermission)).toEqual({
      can_access_development: true,
      can_access_staging: false,
      can_access_production: false,
      can_access_released: false,
    });
  });
});
