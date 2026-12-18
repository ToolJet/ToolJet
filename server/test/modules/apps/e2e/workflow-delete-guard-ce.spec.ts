import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { App } from '@entities/app.entity';
import { AppVersion } from '@entities/app_version.entity';
import { User } from '@entities/user.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import {
  closeTestApp,
  createAdmin,
  createDataQuery,
  createDataSource,
  findEntity,
  initTestApp,
  resolveOrSeedDefaultBranch,
  saveEntity,
  seedDashboardApp,
  uniqueEmail,
  updateEntity,
} from 'test-helper';

/** @group platform */
describe('DELETE /api/apps/:id | workflow in use (community edition)', () => {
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

  async function seedConsumer(
    owner: User,
    target: string,
    opts: { name: string; branchId?: string; stub?: boolean; type?: string }
  ) {
    const { app, version } = await seedDashboardApp(nestApp, {
      user: owner,
      name: opts.name,
      branchId: opts.branchId,
      type: opts.type,
    });
    await updateEntity(AppVersion, version.id, { appName: opts.name } as Partial<AppVersion>);
    const dataSource = await createDataSource(nestApp, {
      name: `workflows-${randomUUID()}`,
      kind: 'workflows',
      appVersion: version,
    });
    await createDataQuery(nestApp, {
      name: 'call-workflow',
      dataSource,
      appVersion: version,
      options: { workflowId: target, workflowVersionId: null, params: [] },
    });
    if (opts.stub) await updateEntity(AppVersion, version.id, { isStub: true });
    return app;
  }

  async function setup(prefix: string, type = 'workflow') {
    const admin = await createAdmin(nestApp, uniqueEmail(prefix));
    await resolveOrSeedDefaultBranch(admin.workspace.id);
    const { app } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Shared', type });
    const coRel = randomUUID();
    await updateEntity(App, app.id, { co_relation_id: coRel } as Partial<App>);
    return { admin, app, coRel };
  }

  it('should refuse and name the caller when a query calls the workflow by its correlation id', async () => {
    const { admin, app, coRel } = await setup('ce-wfguard-used');
    await seedConsumer(admin.user, coRel, { name: 'Consumer' });

    const res = await deleteApp(admin, app.id);

    expect(res.statusCode).toBe(400);
    expect(res.body.message).toBe('Cannot delete this workflow.\nUsed by:\nConsumer');
    expect(await findEntity(App, { id: app.id })).toBeTruthy();
  });

  it('should refuse when the only caller is on another branch, since the delete removes every branch', async () => {
    const { admin, app, coRel } = await setup('ce-wfguard-branch');
    const feature = await saveEntity(WorkspaceBranch, {
      organizationId: admin.workspace.id,
      name: 'feature-ce',
      isDefault: false,
    } as WorkspaceBranch);
    await seedConsumer(admin.user, coRel, { name: 'Feature consumer', branchId: feature.id });

    const res = await deleteApp(admin, app.id);

    expect(res.statusCode).toBe(400);
  });

  it('should allow the delete when the only callers are in another workspace or are git-sync stubs', async () => {
    const { admin, app, coRel } = await setup('ce-wfguard-scope');
    const other = await createAdmin(nestApp, uniqueEmail('ce-wfguard-scope-other'));
    await resolveOrSeedDefaultBranch(other.workspace.id);
    await seedConsumer(other.user, coRel, { name: 'Foreign consumer' });
    await seedConsumer(admin.user, coRel, { name: 'Stub consumer', stub: true });

    const res = await deleteApp(admin, app.id);

    expect(res.statusCode).toBe(200);
    expect(await findEntity(App, { id: app.id })).toBeFalsy();
  });

  it('should not check calls when the app deleted is not a workflow', async () => {
    const { admin, app, coRel } = await setup('ce-wfguard-front-end', 'front-end');
    await seedConsumer(admin.user, coRel, { name: 'Consumer' });

    const res = await deleteApp(admin, app.id);

    expect(res.statusCode).toBe(200);
  });
});
