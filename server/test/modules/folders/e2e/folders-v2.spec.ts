/**
 * @group platform
 */

import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { initTestApp, closeTestApp, createUser, createFolder, getExternalApiAuthHeader } from 'test-helper';

jest.setTimeout(120_000);

const FOLDER_KINDS = [
  { path: 'app-folders', type: 'front-end' },
  { path: 'module-folders', type: 'module' },
  { path: 'workflow-folders', type: 'workflow' },
];

describe('Folders v2 (CE)', () => {
  let app: INestApplication;
  let workspaceId: string;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    const { organization } = await createUser(app, { email: `folders-v2-ce-${Date.now()}@tooljet.io` });
    workspaceId = organization.id;
  });

  afterEach(() => jest.resetAllMocks());
  afterAll(async () => closeTestApp(app), 60000);

  for (const kind of FOLDER_KINDS) {
    const base = () => `/api/v2/ext/workspaces/${workspaceId}/${kind.path}`;

    it(`Folders v2 | ${kind.path} routes | should not serve any folder route on the Community Edition`, async () => {
      const folder = await createFolder(app, { name: 'Finance', type: kind.type, organizationId: workspaceId });
      const auth = getExternalApiAuthHeader(app);
      const server = app.getHttpServer();

      await request(server).get(base()).set('Authorization', auth).expect(404);
      await request(server).post(base()).set('Authorization', auth).send({ name: 'New' }).expect(404);
      await request(server).get(`${base()}/${folder.id}`).set('Authorization', auth).expect(404);
      await request(server).patch(`${base()}/${folder.id}`).set('Authorization', auth).send({ name: 'X' }).expect(404);
      await request(server).delete(`${base()}/${folder.id}`).set('Authorization', auth).expect(404);
    });
  }
});
