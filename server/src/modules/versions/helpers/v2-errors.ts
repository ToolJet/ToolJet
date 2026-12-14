import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  NotAcceptableException,
  UnprocessableEntityException,
} from '@nestjs/common';

// The dashboard answers 400/403/406 for version lifecycle rules; the v2 contract names them 403, 409 or 422.
const REMAPS: [RegExp, (message: string) => HttpException][] = [
  [/You do not have permissions to perform this action/i, (m) => new ForbiddenException(m)],
  [/Only one draft version is allowed/i, (m) => new ConflictException(m)],
  [/cannot delete a released version/i, (m) => new ConflictException(m)],
  [
    /Cannot delete only version|head of the .* branch|last draft version|version on a feature branch/i,
    (m) => new ConflictException(m),
  ],
  [/Cannot delete this version\.\s*Used by/i, (m) => new ConflictException(m)],
  [/slug conflicts/i, (m) => new ConflictException(m)],
  [/cannot promote a draft version/i, (m) => new UnprocessableEntityException(m)],
  [/only release when the version is promoted/i, (m) => new UnprocessableEntityException(m)],
  [/^(Save|Promote|Release) blocked/i, (m) => new UnprocessableEntityException(m)],
  [/Cannot save version/i, (m) => new UnprocessableEntityException(m)],
  [/Promotion target/i, (m) => new UnprocessableEntityException(m)],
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
      if (remap) throw remap[1](message);
    }
    throw error;
  }
};
