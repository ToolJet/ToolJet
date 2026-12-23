import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { closeTestApp, createAdmin, initTestApp, resolveOrSeedDefaultBranch, uniqueEmail } from 'test-helper';

/** @group platform */
describe('WorkflowsController dependents (community edition)', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  it('should answer 501 for the dependents list and for the consumers list', async () => {
    const admin = await createAdmin(nestApp, uniqueEmail('wfdep-ce'));
    await resolveOrSeedDefaultBranch(admin.workspace.id);
    const headers = { Cookie: admin.cookie, 'tj-workspace-id': admin.workspace.id };
    const id = randomUUID();

    const dependents = await request(nestApp.getHttpServer()).get(`/api/workflows/${id}/dependents`).set(headers);
    const consumers = await request(nestApp.getHttpServer()).get(`/api/workflows/${id}/consumers`).set(headers);

    expect([dependents.statusCode, consumers.statusCode]).toEqual([501, 501]);
  });
});
