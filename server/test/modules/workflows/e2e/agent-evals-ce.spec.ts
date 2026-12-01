/** @group workflows */
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { buildTestSession, closeTestApp, createUser, initTestApp } from 'test-helper';

describe('AgentEvalsController in the community edition', () => {
  let app: INestApplication;
  let workspaceId: string;
  let cookie: string[];

  beforeAll(async () => {
    ({ app } = await initTestApp({ edition: 'ce' }));
    const { user, organization } = await createUser(app, { email: 'agent-evals-ce-admin@tooljet.io' });
    workspaceId = organization.id;
    ({ tokenCookie: cookie } = await buildTestSession(user, workspaceId));
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  it.each([['get'], ['post']] as const)(
    'should answer 403 to an admin on %s /api/agent-eval-suites',
    async (method) => {
      await request(app.getHttpServer())
        [method]('/api/agent-eval-suites')
        .set('Cookie', cookie)
        .set('tj-workspace-id', workspaceId)
        .send({ name: 'Invoices', workflowId: '00000000-0000-4000-8000-000000000000', agentNodeId: 'agent' })
        .expect(403);
    }
  );

  it.each([['/workflows/00000000-0000-4000-8000-000000000000/agent-nodes'], ['/model-sources']])(
    'should answer 403 to an admin on GET /api/agent-eval-suites%s',
    async (path) => {
      await request(app.getHttpServer())
        .get(`/api/agent-eval-suites${path}`)
        .set('Cookie', cookie)
        .set('tj-workspace-id', workspaceId)
        .expect(403);
    }
  );

  it('should answer 403 to an admin on POST /api/agent-eval-suites/:id/runs', async () => {
    await request(app.getHttpServer())
      .post('/api/agent-eval-suites/00000000-0000-4000-8000-000000000000/runs')
      .set('Cookie', cookie)
      .set('tj-workspace-id', workspaceId)
      .send({})
      .expect(403);
  });
});
