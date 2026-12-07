/**
 * The repository lookups behind ValidateCommentThreadGuard: they find a thread or comment only inside the given
 * workspace, which is what stops a user from reaching another workspace's comments by id.
 *
 * @group platform
 */
import { INestApplication } from '@nestjs/common';
import { initTestApp, closeTestApp, createAdmin, createApplication, getDefaultDataSource } from 'test-helper';
import { CommentThreadsRepository } from '@modules/comments/repository';
import { AppCommentThread } from '@entities/app_comment_thread.entity';
import { AppComment } from '@entities/app_comment.entity';

describe('CommentThreadsRepository', () => {
  const MISSING_ID = '6f1c2a3e-1d2b-4c5d-8e9f-0a1b2c3d4e5f';
  let app: INestApplication;
  let repository: CommentThreadsRepository;
  let ownWorkspaceId: string;
  let otherWorkspaceId: string;
  let appId: string;
  let threadId: string;
  let commentId: string;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    repository = new CommentThreadsRepository(getDefaultDataSource());

    const owner = await createAdmin(app, 'comments-repo-owner@tooljet.io');
    const outsider = await createAdmin(app, 'comments-repo-outsider@tooljet.io');
    ownWorkspaceId = owner.user.organizationId;
    otherWorkspaceId = outsider.user.organizationId;
    appId = (await createApplication(app, { name: 'Commented app', user: owner.user })).id;

    const manager = getDefaultDataSource().manager;
    const thread = await manager.save(
      manager.create(AppCommentThread, {
        organizationId: ownWorkspaceId,
        appId,
        anchorType: 'canvas',
        offsetX: 10,
        offsetY: 20,
        createdBy: owner.user.id,
      })
    );
    threadId = thread.id;
    commentId = (await manager.save(manager.create(AppComment, { threadId, userId: owner.user.id, body: 'Hi' }))).id;
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60000);

  describe('findThreadAppId', () => {
    it('should return the app id with a thread in the given workspace', async () => {
      expect(await repository.findThreadAppId(threadId, ownWorkspaceId)).toBe(appId);
    });

    it('should return null with a thread of another workspace', async () => {
      expect(await repository.findThreadAppId(threadId, otherWorkspaceId)).toBeNull();
    });

    it('should return null with an unknown thread', async () => {
      expect(await repository.findThreadAppId(MISSING_ID, ownWorkspaceId)).toBeNull();
    });
  });

  describe('findCommentAppId', () => {
    it('should return the thread app id with a comment in the given workspace', async () => {
      expect(await repository.findCommentAppId(commentId, ownWorkspaceId)).toBe(appId);
    });

    it('should return null with a comment of another workspace', async () => {
      expect(await repository.findCommentAppId(commentId, otherWorkspaceId)).toBeNull();
    });

    it('should return null with an unknown comment', async () => {
      expect(await repository.findCommentAppId(MISSING_ID, ownWorkspaceId)).toBeNull();
    });
  });
});
