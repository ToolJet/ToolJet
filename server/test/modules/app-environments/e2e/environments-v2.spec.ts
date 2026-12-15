/**
 * @group platform
 */

import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { initTestApp, closeTestApp, createUser } from 'test-helper';

jest.setTimeout(120_000);

describe('Environments v2 (CE)', () => {
  let app: INestApplication;
  let extApiToken: string;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    extApiToken = app.get(ConfigService).get<string>('EXTERNAL_API_ACCESS_TOKEN');
  });

  afterEach(() => jest.resetAllMocks());
  afterAll(async () => closeTestApp(app), 60000);

  it('Environments v2 | GET /environments | should return 404 because the route is not registered', async () => {
    const { organization } = await createUser(app, { email: `env-v2-ce-${Date.now()}@tooljet.io` });

    await request(app.getHttpServer())
      .get(`/api/v2/ext/workspaces/${organization.id}/environments`)
      .set('Authorization', `Basic ${extApiToken}`)
      .expect(404);
  });
});
