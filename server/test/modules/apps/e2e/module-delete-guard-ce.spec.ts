import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { App } from '@entities/app.entity';
import { AppVersion } from '@entities/app_version.entity';
import { Component } from '@entities/component.entity';
import { Page } from '@entities/page.entity';
import { User } from '@entities/user.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import {
  closeTestApp,
  createAdmin,
  findEntity,
  findEntityOrFail,
  initTestApp,
  resolveOrSeedDefaultBranch,
  saveEntity,
  seedDashboardApp,
  uniqueEmail,
  updateEntity,
} from 'test-helper';

const IN_USE = 'This module is currently used in one or more apps. Remove its dependencies before deleting it.';

/** @group platform */
describe('DELETE /api/apps/:id | module in use (community edition)', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  type Admin = Awaited<ReturnType<typeof createAdmin>>;

  const deleteApp = (admin: Admin, id: string) =>
    request(nestApp.getHttpServer())
      .delete(`/api/apps/${id}`)
      .set({ Cookie: admin.cookie, 'tj-workspace-id': admin.workspace.id });

  async function embed(versionId: string, moduleAppId: string) {
    const page = await findEntityOrFail(Page, { appVersionId: versionId } as Partial<Page>);
    await saveEntity(Component, {
      name: `viewer-${randomUUID().slice(0, 8)}`,
      type: 'ModuleViewer',
      pageId: page.id,
      properties: { moduleAppId: { value: moduleAppId }, moduleVersionId: { value: '' } },
      general: {},
      styles: {},
      generalStyles: {},
      validation: {},
    } as unknown as Component);
  }

  async function seedConsumer(owner: User, moduleAppId: string, opts: { branchId?: string; stub?: boolean } = {}) {
    const { version } = await seedDashboardApp(nestApp, { user: owner, name: 'Consumer', branchId: opts.branchId });
    await embed(version.id, moduleAppId);
    if (opts.stub) await updateEntity(AppVersion, version.id, { isStub: true });
  }

  async function setup(prefix: string, type = 'module') {
    const admin = await createAdmin(nestApp, uniqueEmail(prefix));
    await resolveOrSeedDefaultBranch(admin.workspace.id);
    const { app } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Shared', type });
    const coRel = randomUUID();
    await updateEntity(App, app.id, { co_relation_id: coRel } as Partial<App>);
    return { admin, app, coRel };
  }

  it('should refuse when a consumer embeds the module by its correlation id', async () => {
    const { admin, app, coRel } = await setup('ce-guard-used');
    await seedConsumer(admin.user, coRel);

    const res = await deleteApp(admin, app.id);

    expect(res.statusCode).toBe(400);
    expect(res.body.message).toBe(IN_USE);
    expect(await findEntity(App, { id: app.id })).toBeTruthy();
  });

  it('should refuse when the only consumer is on another branch, since the delete removes every branch', async () => {
    const { admin, app, coRel } = await setup('ce-guard-branch');
    const feature = await saveEntity(WorkspaceBranch, {
      organizationId: admin.workspace.id,
      name: 'feature-ce',
      isDefault: false,
    } as WorkspaceBranch);
    await seedConsumer(admin.user, coRel, { branchId: feature.id });

    const res = await deleteApp(admin, app.id);

    expect(res.statusCode).toBe(400);
  });

  it('should allow the delete when a component holds the module id instead of its correlation id', async () => {
    const { admin, app } = await setup('ce-guard-app-id');
    await seedConsumer(admin.user, app.id);

    const res = await deleteApp(admin, app.id);

    expect(res.statusCode).toBe(200);
    expect(await findEntity(App, { id: app.id })).toBeFalsy();
  });

  it('should allow the delete when the only consumers are in another workspace or are git-sync stubs', async () => {
    const { admin, app, coRel } = await setup('ce-guard-scope');
    const other = await createAdmin(nestApp, uniqueEmail('ce-guard-scope-other'));
    await resolveOrSeedDefaultBranch(other.workspace.id);
    await seedConsumer(other.user, coRel);
    await seedConsumer(admin.user, coRel, { stub: true });

    const res = await deleteApp(admin, app.id);

    expect(res.statusCode).toBe(200);
  });

  it('should not check embeds when the app deleted is not a module', async () => {
    const { admin, app, coRel } = await setup('ce-guard-front-end', 'front-end');
    await seedConsumer(admin.user, coRel);

    const res = await deleteApp(admin, app.id);

    expect(res.statusCode).toBe(200);
  });
});
