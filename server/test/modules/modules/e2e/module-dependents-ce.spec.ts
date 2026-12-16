import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { App } from '@entities/app.entity';
import {
  closeTestApp,
  createAdmin,
  createApplication,
  initTestApp,
  resolveOrSeedDefaultBranch,
  uniqueEmail,
  updateEntity,
} from 'test-helper';

/** @group platform */
describe('ModulesController dependents (community edition)', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  it('should deny the list the way module creation is denied', async () => {
    const admin = await createAdmin(nestApp, uniqueEmail('dep-ce'));
    await resolveOrSeedDefaultBranch(admin.workspace.id);
    const module = await createApplication(nestApp, { name: 'CE module', user: admin.user, type: 'module' });
    await updateEntity(App, module.id, { co_relation_id: randomUUID() } as Partial<App>);
    const headers = { Cookie: admin.cookie, 'tj-workspace-id': admin.workspace.id };

    const create = await request(nestApp.getHttpServer())
      .post('/api/modules')
      .set(headers)
      .send({ name: 'New module', type: 'module' });
    const list = await request(nestApp.getHttpServer()).get(`/api/modules/${module.id}/dependents`).set(headers);

    expect(create.statusCode).toBeGreaterThanOrEqual(400);
    expect(list.statusCode).toBe(create.statusCode);
    expect(list.body.message).toBe(create.body.message);
  });
});
