/**
 * @group platform
 */

import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { initTestApp, closeTestApp, createUser, getExternalApiAuthHeader } from 'test-helper';

jest.setTimeout(120_000);

describe('Workspace Groups v2 (CE)', () => {
  let app: INestApplication;
  let workspaceId: string;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    const { organization } = await createUser(app, { email: `groups-v2-ce-${Date.now()}@tooljet.io` });
    workspaceId = organization.id;
  });

  afterAll(async () => closeTestApp(app), 60000);

  it('Workspace Groups v2 | group routes | should not serve any group route on the Community Edition', async () => {
    const base = `/api/v2/ext/workspaces/${workspaceId}/groups`;
    const group = `${base}/00000000-0000-0000-0000-000000000000`;
    const auth = getExternalApiAuthHeader(app);
    const server = app.getHttpServer();

    await request(server).get(base).set('Authorization', auth).expect(404);
    await request(server).post(base).set('Authorization', auth).send({ name: 'New' }).expect(404);
    await request(server).get(group).set('Authorization', auth).expect(404);
    await request(server).patch(group).set('Authorization', auth).send({ name: 'X' }).expect(404);
    await request(server).delete(group).set('Authorization', auth).expect(404);
    await request(server).get(`${group}/users`).set('Authorization', auth).expect(404);
    await request(server).post(`${group}/users`).set('Authorization', auth).send({ user_identifier: 'x' }).expect(404);
    await request(server)
      .post(`${group}/users/bulk`)
      .set('Authorization', auth)
      .send({ user_identifiers: ['x'] })
      .expect(404);
    await request(server).delete(`${group}/users/x`).set('Authorization', auth).expect(404);
  });
});
