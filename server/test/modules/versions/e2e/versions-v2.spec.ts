/**
 * @group platform
 */

import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  initTestApp,
  closeTestApp,
  createUser,
  createApplication,
  createApplicationVersion,
  getExternalApiAuthHeader,
} from 'test-helper';
import { App } from '@entities/app.entity';

jest.setTimeout(120_000);

const RESOURCE_KINDS = [
  { path: 'apps', type: 'front-end' },
  { path: 'modules', type: 'module' },
  { path: 'workflows', type: 'workflow' },
];

describe('Versions v2 (CE)', () => {
  let app: INestApplication;
  let user: Awaited<ReturnType<typeof createUser>>['user'];

  beforeAll(async () => {
    ({ app } = await initTestApp());
    ({ user } = await createUser(app, { email: `versions-v2-ce-${Date.now()}@tooljet.io` }));
  });

  afterEach(() => jest.resetAllMocks());
  afterAll(async () => closeTestApp(app), 60000);

  for (const kind of RESOURCE_KINDS) {
    it(`Versions v2 | ${kind.path}/:identifier/versions routes | should not serve any version or release route on the Community Edition`, async () => {
      const resource = await createApplication(app, { name: `CE ${kind.path} ${Date.now()}`, user, type: kind.type });
      const version = await createApplicationVersion(app, resource as App & { organizationId: string });
      const base = `/api/v2/ext/workspaces/${user.organizationId}/${kind.path}/${resource.id}/versions`;
      const auth = getExternalApiAuthHeader(app);
      const server = app.getHttpServer();

      await request(server).get(base).set('Authorization', auth).expect(404);
      await request(server)
        .post(base)
        .set('Authorization', auth)
        .send({ name: 'v2', version_from_id: version.id })
        .expect(404);
      await request(server).get(`${base}/${version.id}`).set('Authorization', auth).expect(404);
      await request(server).patch(`${base}/${version.id}`).set('Authorization', auth).send({ name: 'v3' }).expect(404);
      await request(server).delete(`${base}/${version.id}`).set('Authorization', auth).expect(404);
      for (const action of ['save', 'promote', 'release']) {
        await request(server).post(`${base}/${version.id}/${action}`).set('Authorization', auth).expect(404);
      }
    });
  }
});
