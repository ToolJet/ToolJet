/**
 * @group platform
 */

import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { initTestApp, closeTestApp, createUser, getExternalApiAuthHeader } from 'test-helper';

jest.setTimeout(120_000);

describe('App and Workflow import/export v2 (CE)', () => {
  let app: INestApplication;
  let base: string;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    const { organization } = await createUser(app, { email: `iev2-ce-${Date.now()}@tooljet.io` });
    base = `/api/v2/ext/workspaces/${organization.id}`;
  });

  afterEach(() => jest.resetAllMocks());
  afterAll(async () => closeTestApp(app), 60000);

  it.each([
    ['POST', '/apps/import'],
    ['GET', '/apps/some-app/export'],
    ['POST', '/workflows/import'],
    ['GET', '/workflows/some-workflow/export'],
  ])(
    'App and Workflow import/export v2 | %s %s | should 404 because the route is not registered on CE',
    async (method, path) => {
      await request(app.getHttpServer())
        [method.toLowerCase() as 'get' | 'post' | 'patch' | 'delete'](`${base}${path}`)
        .set('Authorization', getExternalApiAuthHeader(app))
        .send(method === 'GET' ? undefined : { name: 'CE Resource', definition: {} })
        .expect(404);
    }
  );
});
