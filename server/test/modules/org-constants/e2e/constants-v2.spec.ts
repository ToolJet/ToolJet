/**
 * @group platform
 */

import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { initTestApp, closeTestApp, createUser, getExternalApiAuthHeader } from 'test-helper';

jest.setTimeout(120_000);

describe('Workspace Constants v2 (CE)', () => {
  let app: INestApplication;
  let workspaceId: string;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    const { organization } = await createUser(app, { email: `constants-v2-ce-${Date.now()}@tooljet.io` });
    workspaceId = organization.id;
  });

  afterAll(async () => closeTestApp(app), 60000);

  it('Workspace Constants v2 | constant routes | should not serve any constant route on the Community Edition', async () => {
    const base = `/api/v2/ext/workspaces/${workspaceId}/constants`;
    const constant = `${base}/00000000-0000-0000-0000-000000000000`;
    const auth = getExternalApiAuthHeader(app);
    const server = app.getHttpServer();
    const values = [{ environment_id: '*', value: 'x' }];

    await request(server).get(base).set('Authorization', auth).expect(404);
    await request(server).post(base).set('Authorization', auth).send({ name: 'k', type: 'Global', values }).expect(404);
    await request(server).get(constant).set('Authorization', auth).expect(404);
    await request(server).patch(constant).set('Authorization', auth).send({ name: 'k2' }).expect(404);
    await request(server).delete(constant).set('Authorization', auth).expect(404);
  });
});
