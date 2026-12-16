/** @group platform */
import { BadRequestException, ForbiddenException, HttpException, NotAcceptableException } from '@nestjs/common';
import { asV2VersionError } from '@modules/versions/helpers/v2-errors';

const remapped = async (error: HttpException) => {
  const thrown = await asV2VersionError(() => Promise.reject(error)).catch((e: HttpException) => e);
  return { status: thrown.getStatus(), response: thrown.getResponse() as { message: string; code?: string } };
};

describe('Versions v2 | dashboard error remapping', () => {
  it.each([
    [
      new BadRequestException('You do not have permissions to perform this action'),
      403,
      'MULTI_ENVIRONMENT_NOT_ENABLED',
    ],
    [
      new BadRequestException('Only one draft version is allowed when branching is enabled.'),
      409,
      'DRAFT_ALREADY_EXISTS',
    ],
    [new BadRequestException('You cannot delete a released version'), 409, 'VERSION_RELEASED'],
    [new ForbiddenException('Cannot delete only version of app'), 409, 'LAST_VERSION'],
    [
      new ForbiddenException('main (Draft) version is the head of the main branch and cannot be deleted'),
      409,
      'LAST_VERSION',
    ],
    [new BadRequestException('Cannot delete this version.\nUsed by:\nOrders'), 409, 'MODULE_VERSION_IN_USE'],
    [new BadRequestException('Cannot release — slug conflicts with another released app.'), 409, 'SLUG_CONFLICT'],
    [new BadRequestException('You cannot promote a draft version. Save it first.'), 422, 'CANNOT_PROMOTE_DRAFT'],
    [
      new BadRequestException('Promotion target must be an environment above the current one.'),
      422,
      'INVALID_PROMOTION_TARGET',
    ],
    [new BadRequestException('Cannot edit name or description of a saved version.'), 400, 'VERSION_IMMUTABLE'],
    [
      new BadRequestException('This version uses a developer build of its code, which cannot be released. Run x.'),
      422,
      'DEV_BUILD_PINNED',
    ],
    [
      new BadRequestException('This version uses 2 developer builds of its code, which cannot be released. Run x.'),
      422,
      'DEV_BUILD_PINNED',
    ],
    [
      new BadRequestException({ message: { error: 'Save blocked - Module "Header" has active draft pinned.' } }),
      422,
      'DRAFT_MODULE_DEPENDENCY',
    ],
    [
      new BadRequestException({ message: { error: 'Release blocked - 2 modules need attention. x' } }),
      422,
      'MODULE_NOT_RELEASED',
    ],
  ])('should answer %s with %i and its code', async (error, status, code) => {
    const { status: actualStatus, response } = await remapped(error);
    expect({ status: actualStatus, code: response.code }).toEqual({ status, code });
    expect(response.message).toEqual(expect.any(String));
  });

  it.each([
    [new BadRequestException('You can only release when the version is promoted to production'), 422],
    [new ForbiddenException('Cannot delete the last draft version of app while git sync is enabled'), 409],
    [
      new BadRequestException({ message: { error: 'Save blocked - Workflow "Sync" has a draft version pinned.' } }),
      422,
    ],
    [
      new BadRequestException({ message: { error: 'Promote blocked - table "orders" not available in production.' } }),
      422,
    ],
  ])('should remap %s to %i without a code the spec does not name', async (error, status) => {
    const { status: actualStatus, response } = await remapped(error);
    expect(actualStatus).toBe(status);
    expect(response.code).toBeUndefined();
  });

  it('should answer 409 when the version changed environment', async () => {
    expect((await remapped(new NotAcceptableException())).status).toBe(409);
  });

  it.each([
    new BadRequestException('Something else'),
    new ForbiddenException({
      message: "This version can't be released yet. It has a failed check.",
      reason: 'security_gate',
    }),
  ])('should pass other errors through (%s)', async (error) => {
    await expect(asV2VersionError(() => Promise.reject(error))).rejects.toBe(error);
  });
});
