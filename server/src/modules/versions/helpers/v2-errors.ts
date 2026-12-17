import { ConflictException, HttpException, HttpStatus, NotAcceptableException } from '@nestjs/common';
import { VERSION_RULE, versionRuleOf } from './version-rule';

// v2 errors carry the spec's machine-readable `code` beside the message; the exception filter passes it through on v2 routes.
export const v2VersionError = (status: HttpStatus, message: string, code?: string): HttpException =>
  new HttpException(code ? { message, code } : { message }, status);

// The dashboard answers 400/403/406 for version lifecycle rules; the v2 contract names them 400, 403, 409 or 422.
const REMAPS: Record<VERSION_RULE, [HttpStatus, string?]> = {
  [VERSION_RULE.MULTI_ENVIRONMENT_NOT_LICENSED]: [HttpStatus.FORBIDDEN, 'MULTI_ENVIRONMENT_NOT_ENABLED'],
  [VERSION_RULE.ONLY_ONE_DRAFT]: [HttpStatus.CONFLICT, 'DRAFT_ALREADY_EXISTS'],
  [VERSION_RULE.RELEASED_VERSION]: [HttpStatus.CONFLICT, 'VERSION_RELEASED'],
  [VERSION_RULE.LAST_VERSION]: [HttpStatus.CONFLICT, 'LAST_VERSION'],
  [VERSION_RULE.GIT_DELETE_BLOCKED]: [HttpStatus.CONFLICT],
  [VERSION_RULE.MODULE_VERSION_IN_USE]: [HttpStatus.CONFLICT, 'MODULE_VERSION_IN_USE'],
  [VERSION_RULE.SLUG_CONFLICT]: [HttpStatus.CONFLICT, 'SLUG_CONFLICT'],
  [VERSION_RULE.DEV_BUILD_PINNED]: [HttpStatus.UNPROCESSABLE_ENTITY, 'DEV_BUILD_PINNED'],
  [VERSION_RULE.CANNOT_PROMOTE_DRAFT]: [HttpStatus.UNPROCESSABLE_ENTITY, 'CANNOT_PROMOTE_DRAFT'],
  [VERSION_RULE.NOT_IN_PRODUCTION]: [HttpStatus.UNPROCESSABLE_ENTITY],
  [VERSION_RULE.DRAFT_MODULE_DEPENDENCY]: [HttpStatus.UNPROCESSABLE_ENTITY, 'DRAFT_MODULE_DEPENDENCY'],
  [VERSION_RULE.MODULE_NOT_RELEASED]: [HttpStatus.UNPROCESSABLE_ENTITY, 'MODULE_NOT_RELEASED'],
  [VERSION_RULE.DEPENDENCY_BLOCKED]: [HttpStatus.UNPROCESSABLE_ENTITY],
  [VERSION_RULE.INVALID_PROMOTION_TARGET]: [HttpStatus.UNPROCESSABLE_ENTITY, 'INVALID_PROMOTION_TARGET'],
  [VERSION_RULE.VERSION_IMMUTABLE]: [HttpStatus.BAD_REQUEST, 'VERSION_IMMUTABLE'],
};

// Dashboard errors carry either a string or `{ message: { error } }`.
const messageOf = (error: HttpException): string => {
  const response = error.getResponse();
  if (typeof response === 'string') return response;
  const message = (response as { message?: unknown }).message;
  if (Array.isArray(message)) return message.join(', ');
  if (message && typeof message === 'object') return String((message as { error?: unknown }).error ?? '');
  return String(message ?? error.message);
};

export const asV2VersionError = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    if (error instanceof NotAcceptableException) throw new ConflictException('The version changed environment');
    const rule = versionRuleOf(error);
    if (rule && error instanceof HttpException) {
      const [status, code] = REMAPS[rule];
      throw v2VersionError(status, messageOf(error), code);
    }
    throw error;
  }
};
