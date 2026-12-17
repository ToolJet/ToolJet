import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import { App } from '@entities/app.entity';
import { AppVersion } from '@entities/app_version.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import {
  closeTestApp,
  createAdmin,
  createApplicationVersion,
  createDataQuery,
  createDataSource,
  getDefaultDataSource,
  initTestApp,
  resolveOrSeedDefaultBranch,
  saveEntity,
  seedDashboardApp,
  uniqueEmail,
  updateEntity,
} from 'test-helper';

type Admin = Awaited<ReturnType<typeof createAdmin>>;

/** @group platform */
describe('DashboardAppsController | workflow Used in', () => {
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
      .query({ type: 'workflow', ...query })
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

  async function seedWorkflow(admin: Admin, name: string, opts: { branchId?: string } = {}) {
    const { app, version } = await seedDashboardApp(nestApp, {
      user: admin.user,
      name,
      type: 'workflow',
      branchId: opts.branchId,
    });
    const coRel = randomUUID();
    await updateEntity(App, app.id, { co_relation_id: coRel } as Partial<App>);
    return { app, version, coRel };
  }

  async function callWorkflow(
    version: AppVersion,
    target: string,
    pin?: string | null,
    opts: { snake?: boolean } = {}
  ) {
    const dataSource = await createDataSource(nestApp, {
      name: `workflows-${randomUUID()}`,
      kind: 'workflows',
      appVersion: version,
    });
    const options = opts.snake
      ? { workflow_id: target, ...(pin !== undefined && { workflow_version_id: pin }), params: [] }
      : { workflowId: target, workflowVersionId: pin === undefined ? null : pin, params: [] };
    return createDataQuery(nestApp, { name: `q-${randomUUID().slice(0, 8)}`, dataSource, appVersion: version, options });
  }

  /** A consumer app (or module or workflow) with one version holding a Workflow query per pin. */
  async function consumer(
    admin: Admin,
    target: string,
    name: string,
    opts: {
      type?: string;
      pins?: (string | null | undefined)[];
      branchId?: string;
      stub?: boolean;
      snake?: boolean;
    } = {}
  ) {
    const { app, version } = await seedDashboardApp(nestApp, {
      user: admin.user,
      name,
      type: opts.type,
      branchId: opts.branchId,
    });
    for (const pin of opts.pins ?? [undefined]) await callWorkflow(version, target, pin, { snake: opts.snake });
    if (opts.stub) await updateEntity(AppVersion, version.id, { isStub: true });
    return { app, version };
  }

  async function workspace(prefix: string) {
    const admin = await createAdmin(nestApp, uniqueEmail(prefix));
    const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
    return { admin, branch };
  }

  it('should report how many apps call each workflow', async () => {
    const { admin } = await workspace('wf-used-counts');
    const seven = await seedWorkflow(admin, 'Seven');
    const one = await seedWorkflow(admin, 'One');
    await seedWorkflow(admin, 'Zero');
    for (let i = 0; i < 7; i++) await consumer(admin, seven.coRel, `Seven user ${i}`);
    await consumer(admin, one.coRel, 'One user');

    expect(await counts(admin)).toMatchObject({ Seven: 7, One: 1, Zero: 0 });
  });

  it('should count a consuming app once however many queries, pins or versions call the workflow', async () => {
    const { admin } = await workspace('wf-used-once');
    const target = await seedWorkflow(admin, 'Shared');
    const { app } = await consumer(admin, target.coRel, 'Many pins', {
      pins: ['v1', 'v2', '__default_branch_draft__', '__current_branch__', '', undefined],
    });
    const second = await createApplicationVersion(nestApp, app as App & { organizationId: string });
    await callWorkflow(second, target.coRel, 'v1');
    await consumer(admin, target.coRel, 'Single');

    expect(await counts(admin)).toMatchObject({ Shared: 2 });
  });

  it('should count a query that stores the workflow id and one that uses snake_case keys', async () => {
    const { admin } = await workspace('wf-used-keys');
    const target = await seedWorkflow(admin, 'Keyed');
    await consumer(admin, target.app.id, 'By id');
    await consumer(admin, target.coRel, 'Snake case', { snake: true });

    expect(await counts(admin)).toMatchObject({ Keyed: 2 });
  });

  it('should count modules and workflows that call the workflow and not the workflow itself', async () => {
    const { admin } = await workspace('wf-used-types');
    const inner = await seedWorkflow(admin, 'Inner');
    const outer = await seedWorkflow(admin, 'Outer');
    await consumer(admin, inner.coRel, 'A module', { type: 'module' });
    await callWorkflow(outer.version, inner.coRel);
    await callWorkflow(inner.version, inner.coRel);

    expect(await counts(admin)).toMatchObject({ Inner: 2, Outer: 0 });
  });

  it('should not count consumers of another workspace that carry the same co_relation_id', async () => {
    const { admin, branch } = await workspace('wf-used-tenant');
    const target = await seedWorkflow(admin, 'Tenant workflow');
    const other = await workspace('wf-used-tenant-other');
    // On this workspace's branch id, so the branch scope lets it through and only the workspace filter can exclude it.
    await consumer(other.admin, target.coRel, 'Foreign consumer', { branchId: branch.id });
    await consumer(admin, target.coRel, 'Local consumer');

    expect(await counts(admin)).toMatchObject({ 'Tenant workflow': 1 });
  });

  it('should not count git-sync stub consumers', async () => {
    const { admin } = await workspace('wf-used-stub');
    const target = await seedWorkflow(admin, 'Stub workflow');
    await consumer(admin, target.coRel, 'Stub consumer', { stub: true });
    await consumer(admin, target.coRel, 'Real consumer');

    expect(await counts(admin)).toMatchObject({ 'Stub workflow': 1 });
  });

  it('should still answer when an unrelated query holds an escaped NUL in its options', async () => {
    const { admin } = await workspace('wf-used-poison');
    const target = await seedWorkflow(admin, 'Poisoned');
    await consumer(admin, target.coRel, 'Healthy consumer');
    const { version } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Unrelated app' });
    const poisoned = await callWorkflow(version, randomUUID());
    await getDefaultDataSource().query(`UPDATE data_queries SET options = $2::json WHERE id = $1`, [
      poisoned.id,
      `{"workflowId":"${randomUUID()}","note":"a\\u0000b"}`,
    ]);

    expect(await counts(admin)).toMatchObject({ Poisoned: 1 });
  });

  it('should count only consumers on the listed branch', async () => {
    const { admin, branch } = await workspace('wf-used-branch');
    const feature = await saveEntity(WorkspaceBranch, {
      organizationId: admin.workspace.id,
      name: 'feature-used-in',
      isDefault: false,
    } as WorkspaceBranch);
    const target = await seedWorkflow(admin, 'Branchy');
    // The workflow needs a version on the feature branch to be listed there.
    const onFeature = await createApplicationVersion(nestApp, target.app as App & { organizationId: string });
    await updateEntity(AppVersion, onFeature.id, { branchId: feature.id });
    await consumer(admin, target.coRel, 'Main one', { branchId: branch.id });
    await consumer(admin, target.coRel, 'Main two', { branchId: branch.id });
    await consumer(admin, target.coRel, 'Feature one', { branchId: feature.id });

    expect(await counts(admin)).toMatchObject({ Branchy: 2 });
    expect(await counts(admin, { branch_id: feature.id })).toMatchObject({ Branchy: 1 });
  });

  it('should filter to unused workflows and count only those in total', async () => {
    const { admin } = await workspace('wf-used-filter');
    const used = await seedWorkflow(admin, 'Filter used');
    await seedWorkflow(admin, 'Filter idle one');
    await seedWorkflow(admin, 'Filter idle two');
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
    const { admin } = await workspace('wf-used-sort');
    // Created in an order that matches neither the name order nor the count order.
    const bravo = await seedWorkflow(admin, 'Sort Bravo');
    const alpha = await seedWorkflow(admin, 'Sort Alpha');
    const charlie = await seedWorkflow(admin, 'Sort Charlie');
    await seedWorkflow(admin, 'Sort Delta');
    await consumer(admin, bravo.coRel, 'Sort c1');
    await consumer(admin, alpha.coRel, 'Sort c2');
    for (let i = 0; i < 3; i++) await consumer(admin, charlie.coRel, `Sort c3-${i}`);

    const sorted = (sort: string) => names(admin, { sort });
    expect(await sorted('used_in_desc')).toEqual(['Sort Charlie', 'Sort Alpha', 'Sort Bravo', 'Sort Delta']);
    expect(await sorted('used_in_asc')).toEqual(['Sort Delta', 'Sort Alpha', 'Sort Bravo', 'Sort Charlie']);
  });

  it('should keep refusing the used_in options for app types other than module and workflow', async () => {
    const { admin } = await workspace('wf-used-other-types');
    const target = await seedWorkflow(admin, 'Other types workflow');
    await consumer(admin, target.coRel, 'Plain app');

    const apps = await list(admin, { type: 'front-end' }).expect(200);

    expect(apps.body.items.find((i: { name: string }) => i.name === 'Plain app')).not.toHaveProperty('used_in_count');
    await list(admin, { type: 'front-end', used_in: 'unused' }).expect(400);
    await list(admin, { type: 'front-end', sort: 'used_in_desc' }).expect(400);
  });

  it('should read the Used in count without a statement per workflow', async () => {
    const { admin } = await workspace('wf-used-statements');
    const first = await seedWorkflow(admin, 'Batch 0');
    await consumer(admin, first.coRel, 'Batch consumer');
    for (let i = 1; i < 50; i++) await seedWorkflow(admin, `Batch ${i}`);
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
