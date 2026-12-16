/** @group platform */
import { BadRequestException, ConflictException, UnprocessableEntityException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { asV2CreateError } from '@modules/organization-users/service';
import { ERROR_HANDLER } from '@modules/organizations/constants';
import { USER_ARCHIVED_IN_INSTANCE_MESSAGE } from '@modules/organization-users/constants';

const rejectWith = (error: unknown) => asV2CreateError(() => Promise.reject(error));

const uniqueViolation = () =>
  Object.assign(new QueryFailedError('INSERT INTO users', [], new Error('duplicate key')), { code: '23505' });

describe('Workspace Users v2 | create errors', () => {
  it('should answer 409 for a user who is already a member', async () => {
    const duplicate = new BadRequestException({ message: { error: ERROR_HANDLER.DUPLICATE_EMAIL_PRESENT } });
    await expect(rejectWith(duplicate)).rejects.toThrow(
      new ConflictException('User is already a member of this workspace')
    );
  });

  it('should answer the same 409 when a concurrent create of the same user hits the unique index', async () => {
    const error = await rejectWith(uniqueViolation()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect((error as ConflictException).message).toBe('User is already a member of this workspace');
  });

  it('should answer 422 for a user archived in the instance', async () => {
    await expect(rejectWith(new BadRequestException(USER_ARCHIVED_IN_INSTANCE_MESSAGE))).rejects.toBeInstanceOf(
      UnprocessableEntityException
    );
  });

  it('should pass any other database error through', async () => {
    const notNull = Object.assign(new QueryFailedError('INSERT', [], new Error('null value')), { code: '23502' });
    await expect(rejectWith(notNull)).rejects.toBe(notNull);
  });
});
