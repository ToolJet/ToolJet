/**
 * Comments are EE/Cloud only. On CE the routes and their guards run, and the stub service answers 501.
 *
 * @group platform
 */
import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { initTestApp, closeTestApp, createAdmin, createApplication, getDefaultDataSource } from 'test-helper';
import { AppCommentThread } from '@entities/app_comment_thread.entity';

describe('CommentsController', () => {
  let app: INestApplication;
  let admin: Awaited<ReturnType<typeof createAdmin>>;
  let appId: string;
  let threadId: string;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    admin = await createAdmin(app, 'ce-comments-admin@tooljet.io');
    appId = (await createApplication(app, { name: 'Commented app', user: admin.user })).id;
    const manager = getDefaultDataSource().manager;
    threadId = (
      await manager.save(
        manager.create(AppCommentThread, {
          organizationId: admin.user.organizationId,
          appId,
          anchorType: 'canvas',
          offsetX: 10,
          offsetY: 20,
          createdBy: admin.user.id,
        })
      )
    ).id;
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60000);

  const send = (req: request.Test) =>
    req.set('tj-workspace-id', admin.user.defaultOrganizationId).set('Cookie', admin.cookie);

  describe('GET /api/apps/:id/comment-threads | List threads on CE', () => {
    it('should return 501 for a workspace admin', async () => {
      await send(request(app.getHttpServer()).get(`/api/apps/${appId}/comment-threads`)).expect(501);
    });
  });

  describe('POST /api/comment-threads/:threadId/comments | Reply on CE', () => {
    it('should return 501 for a workspace admin', async () => {
      await send(request(app.getHttpServer()).post(`/api/comment-threads/${threadId}/comments`))
        .send({ body: 'Hi', mentions: [] })
        .expect(501);
    });
  });
});
