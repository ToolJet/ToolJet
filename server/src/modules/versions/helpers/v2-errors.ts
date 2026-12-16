import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  NotAcceptableException,
} from '@nestjs/common';

// v2 errors carry the spec's machine-readable `code` beside the message; the exception filter passes it through on v2 routes.
export const v2VersionError = (status: HttpStatus, message: string, code?: string): HttpException =>
  new HttpException(code ? { message, code } : { message }, status);

// The dashboard answers 400/403/406 for version lifecycle rules; the v2 contract names them 400, 403, 409 or 422.
const REMAPS: [RegExp, HttpStatus, string?][] = [
  [/You do not have permissions to perform this action/i, HttpStatus.FORBIDDEN, 'MULTI_ENVIRONMENT_NOT_ENABLED'],
  [/Only one draft version is allowed/i, HttpStatus.CONFLICT, 'DRAFT_ALREADY_EXISTS'],
  [/cannot delete a released version/i, HttpStatus.CONFLICT, 'VERSION_RELEASED'],
  [/Cannot delete only version|head of the .* branch/i, HttpStatus.CONFLICT, 'LAST_VERSION'],
  [/last draft version|version on a feature branch/i, HttpStatus.CONFLICT],
  [/Cannot delete this version\.\s*Used by/i, HttpStatus.CONFLICT, 'MODULE_VERSION_IN_USE'],
  [/slug conflicts/i, HttpStatus.CONFLICT, 'SLUG_CONFLICT'],
  [/developer builds? of its code, which cannot be released/i, HttpStatus.UNPROCESSABLE_ENTITY, 'DEV_BUILD_PINNED'],
  [/cannot promote a draft version/i, HttpStatus.UNPROCESSABLE_ENTITY, 'CANNOT_PROMOTE_DRAFT'],
  [/only release when the version is promoted/i, HttpStatus.UNPROCESSABLE_ENTITY],
  [/^Save blocked - (Module "|\d+ modules)/i, HttpStatus.UNPROCESSABLE_ENTITY, 'DRAFT_MODULE_DEPENDENCY'],
  [/^Release blocked - (Module "|\d+ modules)/i, HttpStatus.UNPROCESSABLE_ENTITY, 'MODULE_NOT_RELEASED'],
  [/^(Save|Promote|Release) blocked/i, HttpStatus.UNPROCESSABLE_ENTITY],
  [/Cannot save version/i, HttpStatus.UNPROCESSABLE_ENTITY],
  [/Promotion target/i, HttpStatus.UNPROCESSABLE_ENTITY, 'INVALID_PROMOTION_TARGET'],
  [/Cannot edit name or description of a saved version/i, HttpStatus.BAD_REQUEST, 'VERSION_IMMUTABLE'],
];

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
    if (error instanceof BadRequestException || error instanceof ForbiddenException) {
      const message = messageOf(error);
      const remap = REMAPS.find(([pattern]) => pattern.test(message));
      if (remap) throw v2VersionError(remap[1], message, remap[2]);
    }
    throw error;
  }
};
