/** @group platform */
import { NotFoundException } from '@nestjs/common';
import { ValidCommentAppGuard } from '@modules/comments/guards/valid-comment-app.guard';
import { APP_TYPES } from '@modules/apps/constants';
import { makeExecutionContext } from 'test-helper';

describe('ValidCommentAppGuard', () => {
  const APP_ID = '6f1c2a3e-1d2b-4c5d-8e9f-0a1b2c3d4e5f';

  const run = (type: APP_TYPES) => {
    const repository = { findById: jest.fn().mockResolvedValue({ id: APP_ID, type }) };
    const guard = new ValidCommentAppGuard(repository as never);
    const request = { params: { id: APP_ID }, user: { organizationId: 'org-1' } };
    return guard.canActivate(makeExecutionContext({ request }));
  };

  it('should allow a front-end app', async () => {
    await expect(run(APP_TYPES.FRONT_END)).resolves.toBe(true);
  });

  it.each([APP_TYPES.MODULE, APP_TYPES.WORKFLOW])('should return 404 for a %s app', async (type) => {
    await expect(run(type)).rejects.toThrow(NotFoundException);
  });
});
