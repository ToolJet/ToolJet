import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import { App } from '@entities/app.entity';
import { AppVersion } from '@entities/app_version.entity';
import { Component } from '@entities/component.entity';
import { Page } from '@entities/page.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import {
  closeTestApp,
  createAdmin,
  createApplicationVersion,
  findEntityOrFail,
  initTestApp,
  resolveOrSeedDefaultBranch,
  saveEntity,
  seedDashboardApp,
  uniqueEmail,
  updateEntity,
} from 'test-helper';

type Admin = Awaited<ReturnType<typeof createAdmin>>;

/** @group platform */
describe('DashboardAppsController | module Used in', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  const list = (admin: Admin, query: Record<string, unknown>) =>
    request(nestApp.getHttpServer())
      .get('/api/v2/apps')
      .query({ type: 'module', ...query })
      .set('Cookie', admin.cookie)
      .set('tj-workspace-id', admin.workspace.id);

  const counts = async (admin: Admin, query: Record<string, unknown> = {}) => {
    const res = await list(admin, query).expect(200);
    return Object.fromEntries(
      res.body.items.map((i: { name: string; used_in_count: number }) => [i.name, i.used_in_count])
    );
  };

  const names = async (admin: Admin, query: Record<string, unknown>) =>
    (await list(admin, query).expect(200)).body.items.map((i: { name: string }) => i.name);

  async function seedModule(admin: Admin, name: string, opts: { branchId?: string } = {}) {
    const { app, version } = await seedDashboardApp(nestApp, {
      user: admin.user,
      name,
      type: 'module',
      branchId: opts.branchId,
    });
    const coRel = randomUUID();
    await updateEntity(App, app.id, { co_relation_id: coRel } as Partial<App>);
    return { app, version, coRel };
  }

  async function embed(versionId: string, coRel: string, pin?: { versionName?: string; value?: string }) {
    const page = await findEntityOrFail(Page, { appVersionId: versionId } as Partial<Page>);
    await saveEntity(Component, {
      name: `viewer-${randomUUID().slice(0, 8)}`,
      type: 'ModuleViewer',
      pageId: page.id,
      properties: {
        moduleAppId: { value: coRel },
        ...(pin ? { moduleVersionId: { value: pin.value ?? '', ...pin } } : {}),
      },
      general: {},
      styles: {},
      generalStyles: {},
      validation: {},
    } as unknown as Component);
  }

  /** A consumer app (or module) with one version embedding `coRel`, once per pin. */
  async function consumer(
    admin: Admin,
    coRel: string,
    name: string,
    opts: {
      type?: string;
      pins?: ({ versionName?: string; value?: string } | undefined)[];
      branchId?: string;
      stub?: boolean;
    } = {}
  ) {
    const { app, version } = await seedDashboardApp(nestApp, {
      user: admin.user,
      name,
      type: opts.type,
      branchId: opts.branchId,
    });
    for (const pin of opts.pins ?? [undefined]) await embed(version.id, coRel, pin);
    if (opts.stub) await updateEntity(AppVersion, version.id, { isStub: true });
    return { app, version };
  }

  async function workspace(prefix: string) {
    const admin = await createAdmin(nestApp, uniqueEmail(prefix));
    const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
    return { admin, branch };
  }

  it('should report how many apps embed each module', async () => {
    const { admin } = await workspace('mod-used-counts');
    const seven = await seedModule(admin, 'Seven');
    const one = await seedModule(admin, 'One');
    await seedModule(admin, 'Zero');
    for (let i = 0; i < 7; i++) await consumer(admin, seven.coRel, `Seven user ${i}`);
    await consumer(admin, one.coRel, 'One user');

    expect(await counts(admin)).toMatchObject({ Seven: 7, One: 1, Zero: 0 });
  });

  it('should count a consuming app once however many pins or versions embed the module', async () => {
    const { admin } = await workspace('mod-used-once');
    const mod = await seedModule(admin, 'Shared');
    const { app } = await consumer(admin, mod.coRel, 'Many pins', {
      pins: [{ versionName: '2.1' }, { versionName: '3.0' }, { value: '__default_branch_draft__' }, undefined],
    });
    const second = await createApplicationVersion(nestApp, app as App & { organizationId: string });
    await embed(second.id, mod.coRel, { versionName: '2.1' });
    await consumer(admin, mod.coRel, 'Single');

    expect(await counts(admin)).toMatchObject({ Shared: 2 });
  });

  it('should count modules that embed the module and not the module itself', async () => {
    const { admin } = await workspace('mod-used-modules');
    const inner = await seedModule(admin, 'Inner');
    const outer = await seedModule(admin, 'Outer');
    await embed(outer.version.id, inner.coRel);
    await embed(inner.version.id, inner.coRel);

    expect(await counts(admin)).toMatchObject({ Inner: 1, Outer: 0 });
  });

  it('should not count consumers of another workspace that carry the same co_relation_id', async () => {
    const { admin, branch } = await workspace('mod-used-tenant');
    const mod = await seedModule(admin, 'Tenant module');
    const other = await workspace('mod-used-tenant-other');
    // On this workspace's branch id, so the branch scope lets it through and only the workspace filter can exclude it.
    await consumer(other.admin, mod.coRel, 'Foreign consumer', { branchId: branch.id });
    await consumer(admin, mod.coRel, 'Local consumer');

    expect(await counts(admin)).toMatchObject({ 'Tenant module': 1 });
  });

  it('should not count git-sync stub consumers', async () => {
    const { admin } = await workspace('mod-used-stub');
    const mod = await seedModule(admin, 'Stub module');
    await consumer(admin, mod.coRel, 'Stub consumer', { stub: true });
    await consumer(admin, mod.coRel, 'Real consumer');

    expect(await counts(admin)).toMatchObject({ 'Stub module': 1 });
  });

  it('should count only consumers on the listed branch', async () => {
    const { admin, branch } = await workspace('mod-used-branch');
    const feature = await saveEntity(WorkspaceBranch, {
      organizationId: admin.workspace.id,
      name: 'feature-used-in',
      isDefault: false,
    } as WorkspaceBranch);
    const mod = await seedModule(admin, 'Branchy');
    // The module needs a version on the feature branch to be listed there.
    const onFeature = await createApplicationVersion(nestApp, mod.app as App & { organizationId: string });
    await updateEntity(AppVersion, onFeature.id, { branchId: feature.id });
    await consumer(admin, mod.coRel, 'Main one', { branchId: branch.id });
    await consumer(admin, mod.coRel, 'Main two', { branchId: branch.id });
    await consumer(admin, mod.coRel, 'Feature one', { branchId: feature.id });

    expect(await counts(admin)).toMatchObject({ Branchy: 2 });
    expect(await counts(admin, { branch_id: feature.id })).toMatchObject({ Branchy: 1 });
  });

  it('should filter to unused modules and count only those in total', async () => {
    const { admin } = await workspace('mod-used-filter');
    const used = await seedModule(admin, 'Filter used');
    await seedModule(admin, 'Filter idle one');
    await seedModule(admin, 'Filter idle two');
    await consumer(admin, used.coRel, 'Filter consumer');

    const unused = await list(admin, { used_in: 'unused' }).expect(200);
    expect(unused.body.items.map((i: { name: string }) => i.name).sort()).toEqual([
      'Filter idle one',
      'Filter idle two',
    ]);
    expect(unused.body).toMatchObject({ total: 2, counts: { apps: 2 } });
    expect(unused.body.items.every((i: { used_in_count: number }) => i.used_in_count === 0)).toBe(true);

    const usedOnly = await list(admin, { used_in: 'used' }).expect(200);
    expect(usedOnly.body).toMatchObject({ total: 1, items: [{ name: 'Filter used', used_in_count: 1 }] });
  });

  it('should sort by count then name in both directions', async () => {
    const { admin } = await workspace('mod-used-sort');
    // Created in an order that matches neither the name order nor the count order.
    const bravo = await seedModule(admin, 'Sort Bravo');
    const alpha = await seedModule(admin, 'Sort Alpha');
    const charlie = await seedModule(admin, 'Sort Charlie');
    await seedModule(admin, 'Sort Delta');
    await consumer(admin, bravo.coRel, 'Sort c1');
    await consumer(admin, alpha.coRel, 'Sort c2');
    for (let i = 0; i < 3; i++) await consumer(admin, charlie.coRel, `Sort c3-${i}`);

    const sorted = (sort: string) => names(admin, { sort });
    expect(await sorted('used_in_desc')).toEqual(['Sort Charlie', 'Sort Alpha', 'Sort Bravo', 'Sort Delta']);
    expect(await sorted('used_in_asc')).toEqual(['Sort Delta', 'Sort Alpha', 'Sort Bravo', 'Sort Charlie']);
  });

  it('should leave other app types without used_in_count and refuse the used_in options for them', async () => {
    const { admin } = await workspace('mod-used-other-types');
    const mod = await seedModule(admin, 'Other types module');
    await consumer(admin, mod.coRel, 'Plain app');

    const apps = await list(admin, { type: 'front-end' }).expect(200);

    const plain = apps.body.items.find((i: { name: string }) => i.name === 'Plain app');
    expect(plain).toBeDefined();
    expect(plain).not.toHaveProperty('used_in_count');
    await list(admin, { type: 'front-end', used_in: 'unused' }).expect(400);
    await list(admin, { type: 'front-end', sort: 'used_in_desc' }).expect(400);
  });

  it('should reject an unknown used_in value', async () => {
    const { admin } = await workspace('mod-used-invalid');
    await list(admin, { used_in: 'sometimes' }).expect(400);
  });

  it('should read the Used in count without a statement per module', async () => {
    const { admin } = await workspace('mod-used-statements');
    const first = await seedModule(admin, 'Batch 0');
    await consumer(admin, first.coRel, 'Batch consumer');
    for (let i = 1; i < 50; i++) await seedModule(admin, `Batch ${i}`);
    const executions = jest.spyOn(PostgresQueryRunner.prototype, 'query');
    try {
      const measure = async (pageSize: number) => {
        executions.mockClear();
        const res = await list(admin, { page_size: pageSize, sort: 'used_in_desc' }).expect(200);
        expect(res.body.items).toHaveLength(pageSize);
        return executions.mock.calls.length;
      };
      const few = await measure(5);
      expect(await measure(50)).toBe(few);
    } finally {
      executions.mockRestore();
    }
  });
});
