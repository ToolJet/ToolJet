/** @group workflows */
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { buildTestSession, closeTestApp, createUser, initTestApp } from 'test-helper';

describe('AgentSkillsController in the community edition', () => {
  let app: INestApplication;
  let workspaceId: string;
  let cookie: string[];

  beforeAll(async () => {
    ({ app } = await initTestApp({ edition: 'ce' }));
    const { user, organization } = await createUser(app, { email: 'agent-skills-ce-admin@tooljet.io' });
    workspaceId = organization.id;
    ({ tokenCookie: cookie } = await buildTestSession(user, workspaceId));
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  it.each([['get'], ['post']] as const)('should answer 403 to an admin on %s /api/agent-skills', async (method) => {
    await request(app.getHttpServer())
      [method]('/api/agent-skills')
      .set('Cookie', cookie)
      .set('tj-workspace-id', workspaceId)
      .send({ name: 'invoice_rules', description: 'd', instructions: 'i' })
      .expect(403);
  });
});
