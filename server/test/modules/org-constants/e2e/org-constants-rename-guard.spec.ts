import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import {
  closeTestApp,
  createAdmin,
  ensureAppEnvironments,
  getDefaultDataSource,
  initTestApp,
  resolveOrSeedDefaultBranch,
  saveEntity,
  seedDashboardApp,
  uniqueEmail,
} from 'test-helper';

/** @group platform */
describe('Constants rename guard', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  async function setup(type: 'Global' | 'Secret' = 'Global') {
    const admin = await createAdmin(nestApp, uniqueEmail('constant-rename'));
    const organizationId = admin.workspace.id;
    await resolveOrSeedDefaultBranch(organizationId);
    const environments = await ensureAppEnvironments(nestApp, organizationId);
    const headers = { Cookie: admin.cookie, 'tj-workspace-id': organizationId };
    const { body } = await request(nestApp.getHttpServer())
      .post('/api/organization-constants/')
      .set(headers)
      .send({ constant_name: 'API', value: 'original', type, environments: environments.map((env) => env.id) })
      .expect(201);
    const id = body.constant.id as string;

    const useInApp = async (name: string, reference: string, branchId?: string) => {
      const { version } = await seedDashboardApp(nestApp, { user: admin.user, name, branchId });
      await getDefaultDataSource().query(
        `INSERT INTO components (name, type, page_id, properties)
         VALUES ('c', 'Text', (SELECT id FROM pages WHERE app_version_id = $1 LIMIT 1), $2::json)`,
        [version.id, JSON.stringify({ text: { value: reference } })]
      );
    };
    const update = (name?: string, value = 'changed') =>
      request(nestApp.getHttpServer())
        .patch(`/api/organization-constants/${id}`)
        .set(headers)
        .send({ constant_name: name, value, environment_id: environments[0].id });
    const detail = async () =>
      (await request(nestApp.getHttpServer()).get(`/api/v2/organization-constants/${id}`).set(headers).expect(200))
        .body;

    return { organizationId, useInApp, update, detail };
  }

  describe('PATCH /api/organization-constants/:id', () => {
    it('should name the consuming app and preserve the name and values on a refused rename', async () => {
      const { useInApp, update, detail } = await setup();
      await useInApp('Orders app', '{{constants.API}}');
      const before = await detail();

      const res = await update('RENAMED').expect(400);

      expect(res.body.message).toBe('Cannot rename this constant.\nUsed by:\nOrders app');
      expect(await detail()).toEqual(before);
    });

    it('should refuse a rename when only a feature-branch app uses the constant', async () => {
      const { organizationId, useInApp, update, detail } = await setup();
      const branch = await saveEntity(WorkspaceBranch, {
        organizationId,
        name: 'feature',
        isDefault: false,
      } as WorkspaceBranch);
      await useInApp('Feature app', '{{constants.API}}', branch.id);

      const res = await update('RENAMED').expect(400);

      expect(res.body.message).toBe('Cannot rename this constant.\nUsed by:\nFeature app');
      expect(await detail()).toMatchObject({ name: 'API' });
    });

    it('should refuse to rename a referenced Secret', async () => {
      const { useInApp, update } = await setup('Secret');
      await useInApp('Secret reader', '{{secrets.API}}');

      const res = await update('RENAMED').expect(400);

      expect(res.body.message).toBe('Cannot rename this constant.\nUsed by:\nSecret reader');
    });

    it('should rename an unused constant and update its values', async () => {
      const { update, detail } = await setup();
      await update('RENAMED').expect(200);

      expect(await detail()).toMatchObject({
        name: 'RENAMED',
        values: expect.arrayContaining([expect.objectContaining({ has_value: true, value: 'changed' })]),
      });
    });

    it.each([undefined, 'API'])('should update values for a used constant with name %s', async (name) => {
      const { useInApp, update, detail } = await setup();
      await useInApp('Orders app', '{{constants.API}}');

      await update(name).expect(200);

      expect(await detail()).toMatchObject({
        name: 'API',
        values: expect.arrayContaining([expect.objectContaining({ value: 'changed' })]),
      });
    });
  });
});
