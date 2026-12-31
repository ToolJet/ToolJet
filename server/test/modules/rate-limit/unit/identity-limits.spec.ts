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

function fixture(trusted = '') {
  const counts = new Map<string, number>();
  const increment = jest.fn(async (key: string, _ttl: number, limit: number) => {
    const hits = (counts.get(key) || 0) + 1;
    counts.set(key, hits);
    return { isBlocked: hits > limit, timeToBlockExpire: 59 };
  });
  const guard = new IdentityRateGuard(
    { increment } as unknown as RedisThrottlerStorage,
    new ConfigService({ AUTH_TRUSTED_PROXIES: trusted })
  );
  const setHeader = jest.fn();
  const hit = (handler: unknown, account = email, peer = '192.0.2.1', forwarded = '198.51.100.2') => {
    const req = {
      socket: { remoteAddress: peer },
      headers: { 'x-forwarded-for': forwarded },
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
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '59');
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

  it.each(['', '192.0.2.0/24'])('uses the socket unless the peer is explicitly trusted (%s)', async (trusted) => {
    const { hit, increment } = fixture(trusted);
    await hit(auth.login, email, '192.0.2.1', '198.51.100.1');
    await hit(auth.login, email, '192.0.2.1', '198.51.100.2');
    const keys = increment.mock.calls.map((call) => call[0]);
    expect(keys[0] === keys[2]).toBe(!trusted);
    expect(keys[1]).toEqual(keys[3]);
  });
});
