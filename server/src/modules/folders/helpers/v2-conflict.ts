import { BadRequestException, ConflictException } from '@nestjs/common';

// The dashboard answers 400 when git-sync multi-branching locks a folder: rename always, delete while
// any branch still holds an app. The v2 contract answers 409. The delete message is JSON with the branches.
const readMessage = (error: BadRequestException): string => {
  const response = error.getResponse();
  const raw = typeof response === 'string' ? response : String((response as { message?: unknown }).message ?? '');
  try {
    const parsed = JSON.parse(raw) as { message?: string; branches?: string[] } | null;
    if (typeof parsed?.message !== 'string') return raw;
    return parsed.branches?.length ? `${parsed.message} (branches: ${parsed.branches.join(', ')})` : parsed.message;
  } catch {
    return raw;
  }
};

export const asV2FolderConflict = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    if (error instanceof BadRequestException) {
      const message = readMessage(error);
      if (/git-synced|cannot be deleted/i.test(message)) throw new ConflictException(message);
    }
    throw error;
  }
};
