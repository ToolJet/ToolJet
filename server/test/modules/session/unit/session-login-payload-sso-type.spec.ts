/**
 * SessionUtilService.generateLoginResultPayload — records which SSO provider authenticated the session.
 * @group platform
 */
const mockManager = {
  update: jest.fn(),
};
jest.mock('src/helpers/database.helper', () => ({
  dbTransactionWrap: jest.fn((cb: (manager: unknown) => Promise<unknown>) => cb(mockManager)),
}));

import { SessionUtilService } from '@modules/session/util.service';
import { User } from '@entities/user.entity';

const makeSvc = () => {
  const svc = Object.create(SessionUtilService.prototype) as SessionUtilService;
  const internals = svc as unknown as Record<string, unknown>;
  internals.configService = { get: jest.fn().mockReturnValue(undefined) };
  internals.mcpOAuthService = { captureAuthentication: jest.fn().mockResolvedValue(undefined) };
  internals.sign = jest.fn().mockReturnValue('signed-jwt');
  internals.createSession = jest.fn().mockResolvedValue({ id: 'new-session' });
  internals.getPermissionDataToAuthorize = jest.fn().mockResolvedValue({});
  internals.checkUserWorkspaceStatus = jest.fn().mockResolvedValue(false);
  return svc;
};

const signedPayload = (svc: SessionUtilService) =>
  ((svc as unknown as { sign: jest.Mock }).sign.mock.calls[0] as [Record<string, unknown>])[0];

const user = { id: 'user-1', email: 'user@tooljet.io' } as User;
const organization = { id: 'org-1', name: 'Workspace', slug: 'workspace' };
const response = () => ({ cookie: jest.fn() });

describe('SessionUtilService.generateLoginResultPayload | SSO provider on the session', () => {
  afterEach(() => jest.clearAllMocks());

  it('should store the SSO provider of a fresh SSO login in the session token', async () => {
    const svc = makeSvc();
    await svc.generateLoginResultPayload(
      response() as never,
      user,
      organization,
      true,
      false,
      undefined,
      undefined,
      null,
      {
        ssoType: 'google',
        oauthAuthenticationMethod: 'google',
      }
    );

    expect(signedPayload(svc)).toMatchObject({ isSSOLogin: true, ssoType: 'google' });
  });

  it('should keep the SSO provider when the same user switches workspace', async () => {
    const svc = makeSvc();
    const loggedInUser = {
      ...user,
      sessionId: 's-1',
      isSSOLogin: true,
      ssoType: 'openid',
      organizationIds: [],
    } as User;
    await svc.generateLoginResultPayload(response() as never, user, organization, true, false, loggedInUser);

    expect(signedPayload(svc)).toMatchObject({ sessionId: 's-1', ssoType: 'openid' });
  });

  it('should replace the SSO provider when the same user logs in again with another provider', async () => {
    const svc = makeSvc();
    const loggedInUser = {
      ...user,
      sessionId: 's-1',
      isSSOLogin: true,
      ssoType: 'openid',
      organizationIds: [],
    } as User;
    await svc.generateLoginResultPayload(
      response() as never,
      user,
      organization,
      true,
      false,
      loggedInUser,
      undefined,
      null,
      {
        ssoType: 'google',
      }
    );

    expect(signedPayload(svc)).toMatchObject({ ssoType: 'google' });
  });

  it('should not carry the SSO provider of a different previously logged-in user', async () => {
    const svc = makeSvc();
    const otherUser = { id: 'user-2', sessionId: 's-2', isSSOLogin: true, ssoType: 'openid' } as User;
    await svc.generateLoginResultPayload(response() as never, user, organization, false, true, otherUser);

    expect(signedPayload(svc)).not.toHaveProperty('ssoType');
  });

  it('should not return the SSO provider in the login response body', async () => {
    const svc = makeSvc();
    const result = await svc.generateLoginResultPayload(
      response() as never,
      user,
      organization,
      true,
      false,
      undefined,
      undefined,
      null,
      { ssoType: 'google', redirectTo: '/apps' }
    );

    expect(result).not.toHaveProperty('sso_type');
    expect(result).toMatchObject({ redirect_to: '/apps' });
  });
});
