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

const BASE = '/api/v2/ext/users';

describe('Users v2 (CE)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    extApiToken = app.get(ConfigService).get<string>('EXTERNAL_API_ACCESS_TOKEN');
  });

  afterEach(() => jest.resetAllMocks());
  afterAll(async () => closeTestApp(app), 60000);

  it('Users v2 | GET /users | should 404 because the route is not registered on CE', async () => {
    await request(app.getHttpServer()).get(BASE).set('Authorization', getExtAuth()).expect(404);
    await request(app.getHttpServer())
      .get(`${BASE}/${NONEXISTENT_UUID}`)
      .set('Authorization', getExtAuth())
      .expect(404);
    await request(app.getHttpServer())
      .get(`${BASE}/${NONEXISTENT_UUID}/workspaces`)
      .set('Authorization', getExtAuth())
      .expect(404);
  });

  it('Users v2 | PATCH, archive and unarchive | should 404 because the routes are not registered on CE', async () => {
    await request(app.getHttpServer())
      .patch(`${BASE}/${NONEXISTENT_UUID}`)
      .set('Authorization', getExtAuth())
      .send({ name: 'X' })
      .expect(404);
    for (const action of ['archive', 'unarchive']) {
      await request(app.getHttpServer())
        .post(`${BASE}/${NONEXISTENT_UUID}/${action}`)
        .set('Authorization', getExtAuth())
        .expect(404);
    }
  });
});
