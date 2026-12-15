/**
 * @group platform
 */

import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { initTestApp, closeTestApp, createUser, NONEXISTENT_UUID } from 'test-helper';

jest.setTimeout(120_000);

describe('Data Sources v2 (CE)', () => {
  let app: INestApplication;
  let extApiToken: string;
  let base: string;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    extApiToken = app.get(ConfigService).get<string>('EXTERNAL_API_ACCESS_TOKEN');
    const { organization } = await createUser(app, { email: `dsv2-ce-${Date.now()}@tooljet.io` });
    base = `/api/v2/ext/workspaces/${organization.id}/data-sources`;
  });

  afterEach(() => jest.resetAllMocks());
  afterAll(async () => closeTestApp(app), 60000);

  it('Data Sources v2 | GET /data-sources | should return 404 because the route is not registered', async () => {
    await request(app.getHttpServer()).get(base).set('Authorization', `Basic ${extApiToken}`).expect(404);
  });

  it('Data Sources v2 | GET /data-sources/:id and /queries | should return 404 because the routes are not registered', async () => {
    for (const path of [`${base}/${NONEXISTENT_UUID}`, `${base}/${NONEXISTENT_UUID}/queries`]) {
      await request(app.getHttpServer()).get(path).set('Authorization', `Basic ${extApiToken}`).expect(404);
    }
  });

  it('Data Sources v2 | POST /data-sources/:id/test-connection | should return 404 because the route is not registered', async () => {
    await request(app.getHttpServer())
      .post(`${base}/${NONEXISTENT_UUID}/test-connection`)
      .set('Authorization', `Basic ${extApiToken}`)
      .send({})
      .expect(404);
  });
});
