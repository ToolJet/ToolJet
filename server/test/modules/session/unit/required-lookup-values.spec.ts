/** @group security */
jest.mock('@modules/mcp-oauth/service', () => ({ McpOAuthService: class {} }));
const row = { id: 'row-1', expiry: new Date(Date.now() + 60_000), user: {}, organizationUsers: [] };
const manager = {
  find: jest.fn(async () => [row]),
  findOne: jest.fn(async () => row),
  save: jest.fn(async () => row),
  update: jest.fn(async () => ({})),
};
jest.mock('@helpers/database.helper', () => ({
  dbTransactionWrap: (operation) => operation(manager),
  getConnectionInstance: () => ({ manager }),
}));

import { SessionUtilService } from '@modules/session/util.service';
import { UserRepository } from '@modules/users/repositories/repository';

describe('Lookups with a missing value', () => {
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => {
    expect(manager.find).not.toHaveBeenCalled();
    expect(manager.findOne).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 'session-1'],
    ['user-1', undefined],
    [undefined, undefined],
    [null, null],
  ])('should reject the session lookup for user %p and session %p', async (userId, sessionId) => {
    const session = Object.assign(Object.create(SessionUtilService.prototype), {
      configService: { get: () => undefined },
    }) as SessionUtilService;

    await expect(session.validateUserSession(userId, sessionId)).rejects.toMatchObject({ status: 401 });
  });

  it.each([undefined, null, ''])('should find no user for the email %p', async (email) => {
    const users = Object.create(UserRepository.prototype) as UserRepository;

    expect(await users.findByEmail(email)).toBeNull();
    expect(await users.findByEmail(email, 'organization-1', 'active')).toBeNull();
  });
});
