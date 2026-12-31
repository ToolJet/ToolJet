import { AuthService } from '@modules/auth/service';
import { AuthUtilService } from '@modules/auth/util.service';
import { AuthController } from '@modules/auth/controller';
import { AppForgotPasswordDto } from '@modules/auth/dto';
import { USER_STATUS } from '@modules/users/constants/lifecycle';
import { RequestContext } from '@modules/request-context/service';
import { validate } from 'class-validator';
import { createHash } from 'crypto';

const email = 'member@example.org';
const original = process.env.LINK_EXPIRY_MINUTES;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

function fixture(overrides = {}) {
  const user = {
    id: 'user',
    email,
    status: USER_STATUS.ACTIVE,
    passwordExpiry: new Date(Date.now() - 1000),
    expiredPasswordToken: null,
    expiredPasswordTokenExpiry: null,
    forgotPasswordToken: null,
    forgotPasswordTokenExpiry: null,
    passwordRetryCount: 0,
    ...overrides,
  };
  const repository = {
    findByEmail: jest.fn().mockResolvedValue(user),
    getUser: jest.fn(async (where) => (Object.keys(where).every((k) => user[k] === where[k]) ? user : null)),
    updateIf: jest.fn(async (_where, patch) => {
      Object.assign(user, patch);
      return true;
    }),
  };
  const eventEmitter = { emit: jest.fn() };
  const service: AuthService = Object.assign(Object.create(AuthService.prototype), {
    userRepository: repository,
    eventEmitter,
  });
  const sent = () => eventEmitter.emit.mock.calls[eventEmitter.emit.mock.calls.length - 1][1].payload;
  return { service, user, repository, eventEmitter, sent };
}

describe('Password recovery', () => {
  beforeEach(() => {
    delete process.env.LINK_EXPIRY_MINUTES;
    jest.spyOn(RequestContext, 'setLocals').mockImplementation(() => undefined);
  });
  afterEach(() => {
    if (original == null) delete process.env.LINK_EXPIRY_MINUTES;
    else process.env.LINK_EXPIRY_MINUTES = original;
    jest.restoreAllMocks();
  });
  it.each([undefined, '0', '-1', '5bad', '1.5', '999999999999999999999'])(
    'uses a finite default for %s',
    async (setting) => {
      if (setting) process.env.LINK_EXPIRY_MINUTES = setting;
      const { service, user, sent } = fixture();
      const start = Date.now();
      await service.forgotPassword(email);
      expect(user.forgotPasswordTokenExpiry?.getTime()).toBeGreaterThanOrEqual(start + 30 * 60000);
      expect(user.forgotPasswordTokenExpiry.getTime()).toBeLessThanOrEqual(Date.now() + 30 * 60000);
      expect(user.forgotPasswordToken).toBe(digest(sent().token));
    }
  );
  it.each(['forgotPassword', 'passwordExpiredReset'] as const)(
    '%s rotates links and enforces the deadline at submission',
    async (method) => {
      process.env.LINK_EXPIRY_MINUTES = '5';
      const { service, sent, user } = fixture();
      await service[method](email);
      const first = sent().token;
      await service[method](email);
      const second = sent().token;
      expect(sent().to).toBe(email);
      expect(second).not.toBe(first);
      expect(await service.verifyResetToken(first)).toEqual({ valid: false, reason: 'invalid' });
      expect(await service.verifyResetToken(second)).toEqual({ valid: true });
      const field = method === 'forgotPassword' ? 'forgotPasswordTokenExpiry' : 'expiredPasswordTokenExpiry';
      expect(user[field].getTime()).toBeLessThanOrEqual(Date.now() + 5 * 60000);
      user[field] = new Date();
      expect(await service.verifyResetToken(second)).toEqual({ valid: false, reason: 'expired' });
      await expect(service.resetPassword(second, 'Valid-Pass123!')).rejects.toMatchObject({ status: 410 });
      user[field] = null;
      expect((await service.verifyResetToken(second)).valid).toBe(false);
    }
  );
  it.each([
    { passwordExpiry: null },
    { passwordExpiry: new Date(Date.now() + 600000) },
    { status: USER_STATUS.ARCHIVED },
  ])('does not send an expired-password link to an ineligible user %#', async (overrides) => {
    const { service, eventEmitter } = fixture(overrides);
    await service.passwordExpiredReset(email);
    expect(eventEmitter.emit).not.toHaveBeenCalled();
  });
  it('checks expiry eligibility again when the link is used', async () => {
    const { service, sent, user } = fixture();
    await service.passwordExpiredReset(email);
    user.passwordExpiry = null;
    expect((await service.verifyResetToken(sent().token)).valid).toBe(false);
  });
  it('shares the validated request body between both email flows', () => {
    expect(Reflect.getMetadata('design:paramtypes', AuthController.prototype, 'passwordExpiredReset')[0]).toBe(
      AppForgotPasswordDto
    );
  });
  it.each([
    '/applications/dashboard?tab=open',
    'https://elsewhere.example',
    '/applications/../settings',
    '/applications/%2e%2e/home',
    '/applications/',
  ])('permits only application destinations (%s)', async (redirectTo) => {
    const errors = await validate(Object.assign(new AppForgotPasswordDto(), { email, redirectTo }));
    expect(errors.length === 0).toBe(redirectTo.includes('dashboard'));
  });
  it('counts a wrong password normally after the lock expires', async () => {
    const { repository } = fixture({
      passwordRetryCount: 5,
      passwordLockedUntil: new Date(Date.now() - 1000),
      password: '$2b$10$bad',
    });
    const auth: AuthUtilService = Object.assign(Object.create(AuthUtilService.prototype), {
      userRepository: { ...repository, recordFailedPassword: jest.fn() },
      userBanListRepository: { findByEmail: jest.fn() },
      configService: { get: jest.fn() },
    });
    await expect(auth.validateLoginUser(email, 'wrong')).rejects.toThrow('Invalid credentials');
  });
});
