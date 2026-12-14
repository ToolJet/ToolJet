import { BadRequestException, ConflictException } from '@nestjs/common';

// The dashboard answers 400 for a taken name or slug, for a resource still in use, and for a write
// git-sync confines to a feature branch or a draft. The v2 contract answers 409 for all of them.
const CONFLICT_MESSAGES = [/already taken/i, /in use|currently used|referenced by/i, /branch/i, /draft version/i];

const messageOf = (error: BadRequestException | ConflictException): string => {
  const response = error.getResponse();
  if (typeof response === 'string') return response;
  const message = (response as { message?: unknown }).message;
  return Array.isArray(message) ? message.join(', ') : String(message ?? error.message);
};

export const asV2AppConflict = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    if (error instanceof BadRequestException || error instanceof ConflictException) {
      const message = messageOf(error);
      if (CONFLICT_MESSAGES.some((pattern) => pattern.test(message))) throw new ConflictException(message);
    }
    throw error;
  }
};
