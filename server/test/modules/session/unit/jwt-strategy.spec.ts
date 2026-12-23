/**
 * JwtStrategy unit tests: a token on an optional-auth route must still prove a live session.
 *
 * @group platform
 */
import { JwtStrategy } from '@modules/session/jwt/jwt.strategy';

jest.mock('@otel/tracing', () => ({ trackUserActivity: jest.fn(), extractAppIdFromPath: jest.fn() }));

const payload = { sessionId: 's1', username: 'u1', sub: 'a@b.c', organizationIds: ['o1'] };

const build = (validateUserSession: jest.Mock) => {
  const config = { get: () => 'secret' };
  const sessionUtil = { validateUserSession, sign: jest.fn() };
  const userRepository = { findByEmail: jest.fn().mockResolvedValue({}) };
  const logger = { log: jest.fn() };
  return new JwtStrategy(config as never, sessionUtil as never, userRepository as never, {} as never, logger as never);
};

const request = (flags: Record<string, boolean>) => ({ headers: {}, cookies: {}, ...flags }) as never;

describe('JwtStrategy.validate on optional-auth routes', () => {
  it('should reject a token whose session is gone', async () => {
    const validateUserSession = jest.fn().mockRejectedValue(new Error('session gone'));
    const strategy = build(validateUserSession);

    await expect(strategy.validate(request({ isUserNotMandatory: true }), payload as never)).rejects.toBeDefined();
    expect(validateUserSession).toHaveBeenCalledWith('u1', 's1', undefined, { fixedExpiry: false });
  });

  it('should validate the session on mandatory routes too', async () => {
    const validateUserSession = jest.fn().mockRejectedValue(new Error('session gone'));
    const strategy = build(validateUserSession);

    await expect(strategy.validate(request({}), payload as never)).rejects.toBeDefined();
    expect(validateUserSession).toHaveBeenCalledTimes(1);
  });
});
