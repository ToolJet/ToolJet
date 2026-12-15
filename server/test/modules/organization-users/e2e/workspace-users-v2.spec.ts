/**
 * @group platform
 */

import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { initTestApp, closeTestApp, NONEXISTENT_UUID } from 'test-helper';

jest.setTimeout(120_000);

let extApiToken: string;
const getExtAuth = () => `Basic ${extApiToken}`;

const USERS = `/api/v2/ext/workspaces/${NONEXISTENT_UUID}/users`;

describe('Workspace Users v2 (CE)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    extApiToken = app.get(ConfigService).get<string>('EXTERNAL_API_ACCESS_TOKEN');
  });

  afterEach(() => jest.resetAllMocks());
  afterAll(async () => closeTestApp(app), 60000);

  it('Workspace Users v2 | GET /workspaces/:workspaceIdentifier/users | should 404 because the reads are not registered on CE', async () => {
    for (const path of ['', `/${NONEXISTENT_UUID}`, `/${NONEXISTENT_UUID}/groups`]) {
      await request(app.getHttpServer()).get(`${USERS}${path}`).set('Authorization', getExtAuth()).expect(404);
    }
  });

  it('Workspace Users v2 | POST /workspaces/:workspaceIdentifier/users | should 404 because the writes are not registered on CE', async () => {
    await request(app.getHttpServer())
      .post(USERS)
      .set('Authorization', getExtAuth())
      .send({ name: 'X', email: `wu-ce-${Date.now()}@tooljet.io`, password: 'Password1', role: 'end-user' })
      .expect(404);
    await request(app.getHttpServer())
      .post(`${USERS}/bulk`)
      .set('Authorization', getExtAuth())
      .send({ users: [] })
      .expect(404);
    await request(app.getHttpServer())
      .patch(`${USERS}/bulk`)
      .set('Authorization', getExtAuth())
      .send({ users: [] })
      .expect(404);
    await request(app.getHttpServer())
      .patch(`${USERS}/${NONEXISTENT_UUID}`)
      .set('Authorization', getExtAuth())
      .send({ role: 'admin' })
      .expect(404);
    for (const action of ['archive', 'unarchive']) {
      await request(app.getHttpServer())
        .post(`${USERS}/${NONEXISTENT_UUID}/${action}`)
        .set('Authorization', getExtAuth())
        .expect(404);
    }
  });
});
