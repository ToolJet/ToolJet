import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { initTestApp, closeTestApp, createUser, login, ensureAppEnvironments, getDefaultDataSource } from 'test-helper';

/** @group platform */
describe('OrgConstantsPins', () => {
  let app: INestApplication;
  let adminCookie: string[];
  let developerCookie: string[];
  let otherAdminCookie: string[];
  let organizationId: string;
  let otherOrganizationId: string;
  let environmentId: string;
  const ids: Record<string, string> = {};

  const api = (
    method: 'get' | 'post' | 'put' | 'delete',
    path: string,
    cookie: string[],
    workspaceId = organizationId
  ) =>
    request(app.getHttpServer())
      [method](`/api/v2/organization-constants${path}`)
      .set('tj-workspace-id', workspaceId)
      .set('Cookie', cookie);

  const createConstant = async (
    cookie: string[],
    workspaceId: string,
    name: string,
    type: string,
    envIds: string[]
  ) => {
    const response = await request(app.getHttpServer())
      .post('/api/organization-constants/')
      .set('tj-workspace-id', workspaceId)
      .set('Cookie', cookie)
      .send({ constant_name: name, value: `${name}-value`, type, environments: envIds })
      .expect(201);
    return response.body.constant.id as string;
  };

  const pin = (type: string, constantIds: string[], sort = 'name_asc', cookie = adminCookie) =>
    api('post', '/pins', cookie).send({ type, constant_ids: constantIds, sort });

  const list = async (type: string, extra = '') => {
    const response = await api(
      'get',
      `?environment_id=${environmentId}&type=${type}&sort=name_asc${extra}`,
      adminCookie
    ).expect(200);
    return response.body as {
      items: { id: string; name: string; pinned: boolean; pin_position: number | null }[];
      counts: { pinned: number };
    };
  };
  const listNames = async (type: string, extra = '') => (await list(type, extra)).items.map((i) => i.name);

  const clearPins = () => getDefaultDataSource().query('DELETE FROM pinned_items WHERE constant_id IS NOT NULL');

  beforeAll(async () => {
    ({ app } = await initTestApp());
    const admin = await createUser(app, { email: 'admin@tooljet.io', groups: ['admin', 'all_users'] });
    await createUser(app, {
      email: 'developer@tooljet.io',
      groups: ['developer', 'all_users'],
      organization: admin.organization,
    });
    const otherAdmin = await createUser(app, { email: 'other-admin@tooljet.io', groups: ['admin', 'all_users'] });
    organizationId = admin.user.organizationId;
    otherOrganizationId = otherAdmin.user.organizationId;
    const environments = (await ensureAppEnvironments(app, organizationId)).sort((a, b) => a.priority - b.priority);
    environmentId = environments[0].id;
    const otherEnvironmentId = (await ensureAppEnvironments(app, otherOrganizationId))[0].id;

    adminCookie = (await login(app)).tokenCookie;
    developerCookie = (await login(app, 'developer@tooljet.io')).tokenCookie;
    otherAdminCookie = (await login(app, 'other-admin@tooljet.io')).tokenCookie;

    const envIds = environments.map((e) => e.id);
    for (const name of ['alpha', 'beta', 'gamma']) {
      ids[name] = await createConstant(adminCookie, organizationId, name, 'Global', envIds);
    }
    ids.sec_one = await createConstant(adminCookie, organizationId, 'sec_one', 'Secret', envIds);
    ids.foreign = await createConstant(otherAdminCookie, otherOrganizationId, 'foreign', 'Global', [
      otherEnvironmentId,
    ]);
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  beforeEach(clearPins);

  describe('POST /api/v2/organization-constants/pins | Pin constants', () => {
    it('should reject unauthenticated requests', async () => {
      await request(app.getHttpServer()).post('/api/v2/organization-constants/pins').expect(401);
    });

    it('should reject users without constant permission', async () => {
      await pin('Global', [ids.alpha], 'name_asc', developerCookie).expect(403);
    });

    it('should pin constants and list them first with their position', async () => {
      await pin('Global', [ids.gamma]).expect(204);

      const result = await list('Global');

      expect(result.items.map((i) => [i.name, i.pinned, i.pin_position])).toEqual([
        ['gamma', true, 0],
        ['alpha', false, null],
        ['beta', false, null],
      ]);
      expect(result.counts.pinned).toBe(1);
    });

    it('should place a new pin among the existing pins by the active sort', async () => {
      await pin('Global', [ids.gamma]).expect(204);
      await pin('Global', [ids.alpha]).expect(204);
      await pin('Global', [ids.beta]).expect(204);

      expect(await listNames('Global')).toEqual(['alpha', 'beta', 'gamma']);
    });

    it('should order a bulk pin by the active sort', async () => {
      await pin('Global', [ids.gamma, ids.alpha], 'name_desc').expect(204);

      expect(await listNames('Global')).toEqual(['gamma', 'alpha', 'beta']);
    });

    it('should keep pins per type', async () => {
      await pin('Secret', [ids.sec_one]).expect(204);

      expect(await listNames('Global')).toEqual(['alpha', 'beta', 'gamma']);
      expect((await list('Secret')).items[0]).toMatchObject({ name: 'sec_one', pinned: true });
    });

    it('should ignore a constant of the other type', async () => {
      await pin('Global', [ids.sec_one]).expect(204);

      expect((await list('Secret')).counts.pinned).toBe(0);
    });

    it('should store the pin on the workspace default branch', async () => {
      await pin('Global', [ids.alpha]).expect(204);

      const rows = await getDefaultDataSource().query(
        `SELECT b.is_default FROM pinned_items p
         JOIN organization_git_sync_branches b ON b.id = p.branch_id
         WHERE p.constant_id = $1`,
        [ids.alpha]
      );
      expect(rows).toEqual([{ is_default: true }]);
    });

    it('should ignore a constant from another workspace', async () => {
      await pin('Global', [ids.foreign]).expect(204);

      const rows = await getDefaultDataSource().query('SELECT 1 FROM pinned_items WHERE constant_id IS NOT NULL');
      expect(rows).toHaveLength(0);
    });

    it('should reject a body without a sort', async () => {
      await api('post', '/pins', adminCookie)
        .send({ type: 'Global', constant_ids: [ids.alpha] })
        .expect(400);
    });

    it('should be idempotent for a constant that is already pinned', async () => {
      await pin('Global', [ids.alpha]).expect(204);
      await pin('Global', [ids.alpha]).expect(204);

      expect((await list('Global')).counts.pinned).toBe(1);
    });
  });

  describe('PUT /api/v2/organization-constants/pins/order | Reorder pins', () => {
    it('should reorder the pinned group', async () => {
      await pin('Global', [ids.alpha, ids.beta]).expect(204);

      await api('put', '/pins/order', adminCookie)
        .send({ type: 'Global', constant_ids: [ids.beta, ids.alpha] })
        .expect(204);

      expect(await listNames('Global')).toEqual(['beta', 'alpha', 'gamma']);
    });

    it('should reorder only the pins sent, keeping the slots they hold', async () => {
      await pin('Global', [ids.alpha, ids.beta, ids.gamma]).expect(204);

      await api('put', '/pins/order', adminCookie)
        .send({ type: 'Global', constant_ids: [ids.gamma, ids.alpha] })
        .expect(204);

      expect(await listNames('Global')).toEqual(['gamma', 'beta', 'alpha']);
    });

    it('should reject an order that names a constant that is not pinned', async () => {
      await pin('Global', [ids.alpha, ids.beta]).expect(204);

      await api('put', '/pins/order', adminCookie)
        .send({ type: 'Global', constant_ids: [ids.alpha, ids.gamma] })
        .expect(400);
    });
  });

  describe('DELETE /api/v2/organization-constants/pins/:constant_id | Unpin', () => {
    it('should unpin a constant', async () => {
      await pin('Global', [ids.gamma]).expect(204);

      await api('delete', `/pins/${ids.gamma}`, adminCookie).expect(204);

      expect((await list('Global')).counts.pinned).toBe(0);
    });

    it('should not touch a pin in another workspace', async () => {
      await pin('Global', [ids.gamma]).expect(204);

      await api('delete', `/pins/${ids.gamma}`, otherAdminCookie, otherOrganizationId).expect(204);

      expect((await list('Global')).counts.pinned).toBe(1);
    });
  });

  describe('list with pins', () => {
    it('should ignore local pin keys that match no row', async () => {
      expect(await listNames('Global', '&local_pins=env:Global:removed')).toEqual(['alpha', 'beta', 'gamma']);
    });

    it('should remove the pin when the constant is deleted', async () => {
      const id = await createConstant(adminCookie, organizationId, 'temp', 'Global', [environmentId]);
      await pin('Global', [id]).expect(204);

      await api('post', '/bulk-delete', adminCookie)
        .send({ ids: [id] })
        .expect(200);

      const rows = await getDefaultDataSource().query('SELECT 1 FROM pinned_items WHERE constant_id = $1', [id]);
      expect(rows).toHaveLength(0);
    });
  });
});
