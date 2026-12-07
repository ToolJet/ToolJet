/**
 * Comments are EE/Cloud only. On CE the routes exist but never serve data.
 *
 * @group platform
 */
import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { initTestApp, closeTestApp, createAdmin } from 'test-helper';

describe('CommentsController', () => {
  let app: INestApplication;
  let admin: Awaited<ReturnType<typeof createAdmin>>;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    admin = await createAdmin(app, 'ce-comments-admin@tooljet.io');
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60000);

  const send = (req: request.Test) =>
    req.set('tj-workspace-id', admin.user.defaultOrganizationId).set('Cookie', admin.cookie);

  describe('GET /api/apps/:id/comment-threads | List threads on CE', () => {
    it('should return 501 for a workspace admin', async () => {
      await send(
        request(app.getHttpServer()).get('/api/apps/6f1c2a3e-1d2b-4c5d-8e9f-0a1b2c3d4e5f/comment-threads')
      ).expect(501);
    });
  });

  describe('POST /api/comment-threads/:threadId/comments | Reply on CE', () => {
    it('should return 501 for a workspace admin', async () => {
      await send(
        request(app.getHttpServer()).post('/api/comment-threads/6f1c2a3e-1d2b-4c5d-8e9f-0a1b2c3d4e5f/comments')
      ).expect(501);
    });
  });
});
