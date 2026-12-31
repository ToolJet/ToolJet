import { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { ConfigService } from '@nestjs/config';
import { AuthController } from '@modules/auth/controller';
import { OnboardingController } from '@modules/onboarding/controller';
import { OrganizationUsersController } from '@modules/organization-users/controller';
import { IdentityRateGuard } from '@modules/rate-limit/identity.guard';
import { RedisThrottlerStorage } from '@modules/rate-limit/redis-throttler-storage';

const auth = AuthController.prototype;
const onboarding = OnboardingController.prototype;
const email = 'member@example.org';

function fixture(settings: Record<string, string> = {}) {
  const counts = new Map<string, number>();
  const increment = jest.fn(async (key: string, _ttl: number, limit: number, cooldown: number) => {
    const hits = (counts.get(key) || 0) + 1;
    counts.set(key, hits);
    return { isBlocked: hits > limit, timeToBlockExpire: cooldown / 1000 - 1 };
  });
  const guard = new IdentityRateGuard(
    { increment } as unknown as RedisThrottlerStorage,
    new ConfigService({ AUTH_TRUSTED_PROXIES: '', ...settings })
  );
  const setHeader = jest.fn();
  const hit = (handler: unknown, account = email, peer = '192.0.2.1', forwarded = '198.51.100.2') => {
    const req = {
      socket: { remoteAddress: peer },
      headers: { 'x-forwarded-for': forwarded },
      user: { id: 'sender' },
      body: { email: account },
    };
    return guard.canActivate({
      getHandler: () => handler,
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({ setHeader }) }),
    } as unknown as ExecutionContext);
  };
  return { increment, hit, setHeader };
}

describe('Shared authentication request limits', () => {
  it('guards login variants, recovery, signup and invitation routes', () => {
    for (const handler of [
      auth.login,
      auth.organizationLogin,
      auth.superAdminLogin,
      auth.forgotPassword,
      auth.passwordExpiredReset,
      auth.verifyResetToken,
      auth.resetPassword,
      onboarding.signup,
      onboarding.resendInvite,
      onboarding.acceptInvite,
      onboarding.verifyInviteToken,
      onboarding.activateAccountWithToken,
      onboarding.setupAccountFromToken,
      OrganizationUsersController.prototype.create,
    ]) {
      expect(Reflect.getMetadata(GUARDS_METADATA, handler)).toContain(IdentityRateGuard);
    }
  });
  it('shares the email budget across reset routes and addresses without blocking redemption or login', async () => {
    const { hit, setHeader, increment } = fixture();
    await hit(auth.forgotPassword);
    await hit(auth.passwordExpiredReset, email.toUpperCase(), '192.0.2.2');
    await hit(auth.forgotPassword, ' ' + email + ' ');
    await expect(hit(auth.passwordExpiredReset)).rejects.toMatchObject({ status: 429 });
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '899');
    expect(JSON.stringify(increment.mock.calls)).not.toContain(email);
    for (const route of [auth.resetPassword, auth.verifyResetToken, auth.login])
      await expect(hit(route)).resolves.toBe(true);
    await expect(hit(auth.forgotPassword, 'other@example.org')).resolves.toBe(true);
  });
  it('counts signup and resend requests for the same normalized email', async () => {
    const { hit } = fixture();
    await hit(onboarding.signup);
    await hit(onboarding.resendInvite);
    await hit(onboarding.resendInvite);
    await expect(hit(onboarding.signup, email.toUpperCase())).rejects.toMatchObject({ status: 429 });
    await expect(hit(onboarding.acceptInvite)).resolves.toBe(true);
  });

  it('shares one login budget across login forms and keeps recovery available', async () => {
    const { hit } = fixture();
    for (let i = 0; i < 5; i++) {
      await hit(auth.login);
      await hit(auth.organizationLogin);
    }
    await expect(hit(auth.superAdminLogin)).rejects.toMatchObject({ status: 429 });
    await expect(hit(auth.forgotPassword)).resolves.toBe(true);
  });

  it('shares the configured reset email limit and keeps the cooldown independent of the window', async () => {
    const { hit, increment, setHeader } = fixture({
      AUTH_RATE_LIMIT_RESET_EMAIL_PER_ACCOUNT: '1',
      AUTH_RATE_LIMIT_RESET_EMAIL_PER_IP: '4',
      AUTH_RATE_LIMIT_RESET_EMAIL_WINDOW_MINUTES: '8',
      AUTH_RATE_LIMIT_RESET_EMAIL_COOLDOWN_MINUTES: '2',
    });
    await hit(auth.forgotPassword);
    expect(increment).toHaveBeenCalledWith(expect.stringContaining(':ip:'), 480000, 4, 120000, 'identity');
    await expect(hit(auth.passwordExpiredReset)).rejects.toMatchObject({ status: 429 });
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '119');
    await expect(hit(auth.resetPassword)).resolves.toBe(true);
    await expect(hit(onboarding.signup)).resolves.toBe(true);
  });

  it.each([
    ['LOGIN', auth.login, 10, 100, 5],
    ['RESET_EMAIL', auth.forgotPassword, 3, 30, 15],
    ['INVITE_EMAIL', onboarding.signup, 3, 30, 15],
    ['RESET_LINK', auth.verifyResetToken, 0, 60, 5],
    ['INVITE_LINK', onboarding.acceptInvite, 0, 120, 5],
    ['ADMIN_INVITE', OrganizationUsersController.prototype.create, 60, 120, 5],
  ] as const)(
    'keeps the defaults for %s and accepts independent overrides',
    async (group, handler, account, ip, minutes) => {
      const defaults = fixture();
      await defaults.hit(handler);
      const duration = minutes * 60000;
      expect(defaults.increment).toHaveBeenCalledWith(
        expect.stringContaining(':ip:'),
        duration,
        ip,
        duration,
        'identity'
      );
      if (account) {
        expect(defaults.increment).toHaveBeenCalledWith(
          expect.stringContaining(':account:'),
          duration,
          account,
          duration,
          'identity'
        );
      }
      const prefix = `AUTH_RATE_LIMIT_${group}`;
      const custom = fixture({
        [`${prefix}_PER_IP`]: '1',
        [`${prefix}_PER_ACCOUNT`]: '2',
        [`${prefix}_WINDOW_MINUTES`]: '3',
        [`${prefix}_COOLDOWN_MINUTES`]: '7',
      });
      await custom.hit(handler);
      expect(custom.increment).toHaveBeenCalledWith(expect.stringContaining(':ip:'), 180000, 1, 420000, 'identity');
      expect(custom.increment).toHaveBeenCalledTimes(account ? 2 : 1);
      if (account) {
        expect(custom.increment).toHaveBeenCalledWith(
          expect.stringContaining(':account:'),
          180000,
          2,
          420000,
          'identity'
        );
      }
      await expect(custom.hit(handler, 'different@example.org')).rejects.toMatchObject({ status: 429 });
    }
  );

  it.each(['', '0', '-1', '1.5', '10bad', '9999999999999999999'])(
    'uses defaults for invalid values (%s)',
    async (bad) => {
      const { hit, increment } = fixture({
        AUTH_RATE_LIMIT_LOGIN_PER_IP: bad,
        AUTH_RATE_LIMIT_LOGIN_PER_ACCOUNT: bad,
        AUTH_RATE_LIMIT_LOGIN_WINDOW_MINUTES: bad,
        AUTH_RATE_LIMIT_LOGIN_COOLDOWN_MINUTES: bad,
      });
      await hit(auth.login);
      expect(increment).toHaveBeenCalledWith(expect.stringContaining(':ip:'), 300000, 100, 300000, 'identity');
      expect(increment).toHaveBeenCalledWith(expect.stringContaining(':account:'), 300000, 10, 300000, 'identity');
    }
  );

  it('keeps the default cooldown when only the window changes', async () => {
    const { hit, increment } = fixture({ AUTH_RATE_LIMIT_LOGIN_WINDOW_MINUTES: '2' });
    await hit(auth.login);
    expect(increment).toHaveBeenCalledWith(expect.stringContaining(':ip:'), 120000, 100, 300000, 'identity');
  });

  it('falls back only for the setting that would overflow a timer', async () => {
    const { hit, increment } = fixture({
      AUTH_RATE_LIMIT_LOGIN_WINDOW_MINUTES: '35792',
      AUTH_RATE_LIMIT_LOGIN_COOLDOWN_MINUTES: '1',
    });
    await hit(auth.login);
    expect(increment).toHaveBeenCalledWith(expect.stringContaining(':ip:'), 300000, 100, 60000, 'identity');
  });

  it.each(['', '192.0.2.0/24'])('uses the socket unless the peer is explicitly trusted (%s)', async (trusted) => {
    const { hit, increment } = fixture({ AUTH_TRUSTED_PROXIES: trusted });
    await hit(auth.login, email, '192.0.2.1', '198.51.100.1');
    await hit(auth.login, email, '192.0.2.1', '198.51.100.2');
    const keys = increment.mock.calls.map((call) => call[0]);
    expect(keys[0] === keys[2]).toBe(!trusted);
    expect(keys[1]).toEqual(keys[3]);
  });
});
