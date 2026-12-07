/** @group platform */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ValidateCommentThreadGuard } from '@modules/comments/guards/validate-comment-thread.guard';
import { makeExecutionContext } from 'test-helper';

// Threads and comments are addressed by id alone, so the guard is what keeps a user from reaching a thread of
// another workspace. It resolves the app only within the caller's workspace, and the ability check then runs
// against that app.
describe('ValidateCommentThreadGuard', () => {
  const WORKSPACE = 'workspace-a';
  const THREAD_ID = '6f1c2a3e-1d2b-4c5d-8e9f-0a1b2c3d4e5f';
  const COMMENT_ID = '7a2d3b4f-2e3c-4d6e-9f0a-1b2c3d4e5f60';

  const setup = (appId: string | null) => {
    const repository = {
      findThreadAppId: jest.fn().mockResolvedValue(appId),
      findCommentAppId: jest.fn().mockResolvedValue(appId),
    };
    const guard = new ValidateCommentThreadGuard(repository as never);
    const run = (params: Record<string, string>) => {
      const request: Record<string, unknown> = { params, user: { organizationId: WORKSPACE } };
      return { request, result: guard.canActivate(makeExecutionContext({ request })) };
    };
    return { repository, run };
  };

  describe('with a thread id', () => {
    it('should set the thread app as the resource with a thread in the caller workspace', async () => {
      const { repository, run } = setup('app-1');
      const { request, result } = run({ threadId: THREAD_ID });

      await expect(result).resolves.toBe(true);
      expect(repository.findThreadAppId).toHaveBeenCalledWith(THREAD_ID, WORKSPACE);
      expect(request.tj_resource_id).toBe('app-1');
    });

    it('should return 404 with a thread missing from the caller workspace', async () => {
      const { run } = setup(null);
      await expect(run({ threadId: THREAD_ID }).result).rejects.toThrow(NotFoundException);
    });
  });

  describe('with a comment id', () => {
    it('should set the app of the comment thread as the resource with a comment in the caller workspace', async () => {
      const { repository, run } = setup('app-1');
      const { request, result } = run({ commentId: COMMENT_ID });

      await expect(result).resolves.toBe(true);
      expect(repository.findCommentAppId).toHaveBeenCalledWith(COMMENT_ID, WORKSPACE);
      expect(request.tj_resource_id).toBe('app-1');
    });

    it('should return 404 with a comment missing from the caller workspace', async () => {
      const { run } = setup(null);
      await expect(run({ commentId: COMMENT_ID }).result).rejects.toThrow(NotFoundException);
    });
  });

  describe('with a bad id', () => {
    it.each([
      ['no id', {}],
      ['a thread id that is not a uuid', { threadId: 'not-a-uuid' }],
      ['a comment id that is not a uuid', { commentId: 'not-a-uuid' }],
    ])('should return 400 without querying with %s', async (_case, params) => {
      const { repository, run } = setup('app-1');

      await expect(run(params).result).rejects.toThrow(BadRequestException);
      expect(repository.findThreadAppId).not.toHaveBeenCalled();
      expect(repository.findCommentAppId).not.toHaveBeenCalled();
    });
  });
});
