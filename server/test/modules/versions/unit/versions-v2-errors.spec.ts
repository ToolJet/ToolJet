/** @group platform */
import { BadRequestException, ForbiddenException, HttpException, NotAcceptableException } from '@nestjs/common';
import { asV2VersionError } from '@modules/versions/helpers/v2-errors';
import { VERSION_RULE, withVersionRule } from '@modules/versions/helpers/version-rule';

const remapped = async (error: HttpException) => {
  const thrown = await asV2VersionError(() => Promise.reject(error)).catch((e: HttpException) => e);
  return { status: thrown.getStatus(), response: thrown.getResponse() as { message: string; code?: string } };
};

describe('Versions v2 | dashboard error remapping', () => {
  it.each([
    [VERSION_RULE.MULTI_ENVIRONMENT_NOT_LICENSED, 403, 'MULTI_ENVIRONMENT_NOT_ENABLED'],
    [VERSION_RULE.ONLY_ONE_DRAFT, 409, 'DRAFT_ALREADY_EXISTS'],
    [VERSION_RULE.RELEASED_VERSION, 409, 'VERSION_RELEASED'],
    [VERSION_RULE.LAST_VERSION, 409, 'LAST_VERSION'],
    [VERSION_RULE.MODULE_VERSION_IN_USE, 409, 'MODULE_VERSION_IN_USE'],
    [VERSION_RULE.SLUG_CONFLICT, 409, 'SLUG_CONFLICT'],
    [VERSION_RULE.CANNOT_PROMOTE_DRAFT, 422, 'CANNOT_PROMOTE_DRAFT'],
    [VERSION_RULE.INVALID_PROMOTION_TARGET, 422, 'INVALID_PROMOTION_TARGET'],
    [VERSION_RULE.VERSION_IMMUTABLE, 400, 'VERSION_IMMUTABLE'],
    [VERSION_RULE.DEV_BUILD_PINNED, 422, 'DEV_BUILD_PINNED'],
    [VERSION_RULE.DRAFT_MODULE_DEPENDENCY, 422, 'DRAFT_MODULE_DEPENDENCY'],
    [VERSION_RULE.MODULE_NOT_RELEASED, 422, 'MODULE_NOT_RELEASED'],
  ])('should answer the %s rule with %i and its code', async (rule, status, code) => {
    const { status: actualStatus, response } = await remapped(
      withVersionRule(new BadRequestException('Any wording'), rule)
    );
    expect({ status: actualStatus, code: response.code, message: response.message }).toEqual({
      status,
      code,
      message: 'Any wording',
    });
  });

  it.each([
    [VERSION_RULE.NOT_IN_PRODUCTION, 422],
    [VERSION_RULE.GIT_DELETE_BLOCKED, 409],
    [VERSION_RULE.DEPENDENCY_BLOCKED, 422],
  ])('should remap the %s rule to %i without a code the spec does not name', async (rule, status) => {
    const { status: actualStatus, response } = await remapped(withVersionRule(new ForbiddenException('x'), rule));
    expect(actualStatus).toBe(status);
    expect(response.code).toBeUndefined();
  });

  it('should keep the blocked-dialog message of a `{ message: { error } }` body', async () => {
    const error = withVersionRule(
      new BadRequestException({ message: { error: 'Save blocked - Module "Header" has active draft pinned.' } }),
      VERSION_RULE.DRAFT_MODULE_DEPENDENCY
    );
    expect((await remapped(error)).response.message).toBe('Save blocked - Module "Header" has active draft pinned.');
  });

  it('should leave the tagged exception exactly as the dashboard sends it', () => {
    const error = withVersionRule(
      new BadRequestException('You cannot delete a released version'),
      VERSION_RULE.RELEASED_VERSION
    );
    expect({ message: error.message, response: error.getResponse(), keys: Object.keys(error) }).toEqual({
      message: 'You cannot delete a released version',
      response: new BadRequestException('You cannot delete a released version').getResponse(),
      keys: Object.keys(new BadRequestException('x')),
    });
  });

  it('should answer 409 when the version changed environment', async () => {
    expect((await remapped(new NotAcceptableException())).status).toBe(409);
  });

  it.each([
    new BadRequestException('Something else'),
    new BadRequestException('You cannot delete a released version'),
    new ForbiddenException({
      message: "This version can't be released yet. It has a failed check.",
      reason: 'security_gate',
    }),
  ])('should pass untagged errors through, whatever their message (%s)', async (error) => {
    await expect(asV2VersionError(() => Promise.reject(error))).rejects.toBe(error);
  });
});
