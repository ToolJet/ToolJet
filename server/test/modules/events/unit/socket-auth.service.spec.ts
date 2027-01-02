/** @group platform */
import { ConfigService } from '@nestjs/config';
import * as databaseHelper from '@helpers/database.helper';
import { App } from '@entities/app.entity';
import { User } from '@entities/user.entity';
import { OrganizationUser } from '@entities/organization_user.entity';
import { MODULES } from '@modules/app/constants/modules';
import { SocketAuthService } from '@modules/events/socket-auth.service';
import { resetCustomDomainOriginsCache } from '@helpers/custom-domain-origins.helper';

const HOST = 'https://tooljet.synthetic.example';
const DOMAIN_A = 'https://apps.a.example';
const WS_A = '11111111-1111-4111-8111-111111111111';
const WS_B = '22222222-2222-4222-8222-222222222222';
const APP_IN_B = '33333333-3333-4333-8333-333333333333';
const APP_IN_A = '44444444-4444-4444-8444-444444444444';
const USER_ID = '55555555-5555-4555-8555-555555555555';

describe('SocketAuthService', () => {
  const sessionUtilService = { verifyToken: jest.fn(), validateUserSession: jest.fn() };
  const abilityService = { resourceActionsPermission: jest.fn() };
  const rows = {
    apps: {
      [APP_IN_A]: { id: APP_IN_A, organizationId: WS_A, type: 'front-end' },
      [APP_IN_B]: { id: APP_IN_B, organizationId: WS_B, type: 'front-end' },
    },
    user: { id: USER_ID, userType: 'workspace' } as Partial<User>,
    membership: { id: 'ou-1' } as Partial<OrganizationUser> | null,
  };
  const manager = {
    findOne: jest.fn(async (entity, { where }) => {
      if (entity === App) return rows.apps[where.id] ?? null;
      if (entity === User) return { ...rows.user };
      if (entity === OrganizationUser) return rows.membership;
      return null;
    }),
  };
  const dataSource = { manager, query: jest.fn(async () => [{ domain: 'apps.a.example', organization_id: WS_A }]) };
  let settings: Record<string, string>;

  const service = () =>
    new SocketAuthService(
      sessionUtilService as never,
      abilityService as never,
      dataSource as never,
      new ConfigService(settings)
    );

  const request = (headers: Record<string, string>) => ({ headers }) as never;
  const withCookie = (origin?: string) =>
    request({ cookie: 'tj_auth_token=signed; app_id=ignored', ...(origin && { origin }) });

  const session = { username: USER_ID, sessionId: 'session-1', organizationIds: [WS_A] };
  const canEdit = (editable: boolean) =>
    abilityService.resourceActionsPermission.mockResolvedValue({
      [MODULES.APP]: { isAllEditable: false, editableAppsId: editable ? [APP_IN_A] : [] },
    });

  const canEditEverything = () =>
    abilityService.resourceActionsPermission.mockResolvedValue({
      [MODULES.APP]: { isAllEditable: true, editableAppsId: [] },
    });

  beforeEach(() => {
    settings = { TOOLJET_HOST: HOST, ENABLE_CORS: 'false', ENABLE_CUSTOM_DOMAINS: 'true' };
    rows.membership = { id: 'ou-1' };
    rows.user = { id: USER_ID, userType: 'workspace' };
    resetCustomDomainOriginsCache();
    sessionUtilService.verifyToken.mockReturnValue(session);
    sessionUtilService.validateUserSession.mockResolvedValue(undefined);
    canEdit(true);
    jest
      .spyOn(databaseHelper, 'dbTransactionWrap')
      .mockImplementation((operation: (m: unknown) => unknown) => operation(manager) as never);
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  describe('authenticate | the session behind the cookie', () => {
    it('should accept a live session from the instance host', async () => {
      await expect(service().authenticate(withCookie(HOST))).resolves.toEqual({
        userId: USER_ID,
        originWorkspaceId: undefined,
      });
      expect(sessionUtilService.validateUserSession).toHaveBeenCalledWith(USER_ID, 'session-1');
    });

    it('should refuse a socket without a session cookie', async () => {
      await expect(service().authenticate(request({}))).resolves.toBeNull();
    });

    it('should refuse a token with a bad signature', async () => {
      sessionUtilService.verifyToken.mockImplementation(() => {
        throw new Error('invalid signature');
      });

      await expect(service().authenticate(withCookie())).resolves.toBeNull();
    });

    it('should refuse a token whose session has ended (logout, expiry, deactivation)', async () => {
      sessionUtilService.validateUserSession.mockRejectedValue(new Error('Unauthorized'));

      await expect(service().authenticate(withCookie())).resolves.toBeNull();
    });

    it.each([
      ['a personal access token session', { ...session, isPATLogin: true }],
      ['a token without a session', { isAdminApiKeyAuth: true }],
    ])('should refuse %s', async (_, payload) => {
      sessionUtilService.verifyToken.mockReturnValue(payload);

      await expect(service().authenticate(withCookie())).resolves.toBeNull();
    });
  });

  describe('authenticate | the Origin of the upgrade', () => {
    it('should refuse a foreign origin', async () => {
      await expect(service().authenticate(withCookie('https://evil.example'))).resolves.toBeNull();
    });

    it('should still refuse a foreign origin when ENABLE_CORS is on', async () => {
      settings.ENABLE_CORS = 'true';

      await expect(service().authenticate(withCookie('https://evil.example'))).resolves.toBeNull();
    });

    it('should accept a socket with no Origin (non-browser client)', async () => {
      await expect(service().authenticate(withCookie())).resolves.toMatchObject({ userId: USER_ID });
    });

    it('should bind a custom-domain socket to that domain workspace', async () => {
      await expect(service().authenticate(withCookie(DOMAIN_A))).resolves.toEqual({
        userId: USER_ID,
        originWorkspaceId: WS_A,
      });
    });
  });

  describe('authenticate | joining an app room', () => {
    it('should let a builder who can edit the app join its room', async () => {
      await expect(service().authenticate(withCookie(HOST), { appId: APP_IN_A })).resolves.toMatchObject({
        userId: USER_ID,
      });
      expect(abilityService.resourceActionsPermission).toHaveBeenCalledWith(
        expect.objectContaining({ id: USER_ID, organizationId: WS_A }),
        { organizationId: WS_A, resources: [{ resource: MODULES.APP, resourceId: APP_IN_A }] },
        manager
      );
    });

    it('should refuse an app of a workspace the session is not logged in to', async () => {
      canEditEverything();
      await expect(service().authenticate(withCookie(HOST), { appId: APP_IN_B })).resolves.toBeNull();
    });

    it('should refuse an app from another workspace custom domain', async () => {
      canEditEverything();
      sessionUtilService.verifyToken.mockReturnValue({ ...session, organizationIds: [WS_A, WS_B] });

      await expect(service().authenticate(withCookie(DOMAIN_A), { appId: APP_IN_B })).resolves.toBeNull();
    });

    it('should refuse a user who is no longer an active member of the workspace', async () => {
      rows.membership = null;

      await expect(service().authenticate(withCookie(HOST), { appId: APP_IN_A })).resolves.toBeNull();
    });

    it('should refuse a member who cannot edit the app', async () => {
      canEdit(false);

      await expect(service().authenticate(withCookie(HOST), { appId: APP_IN_A })).resolves.toBeNull();
    });

    it('should let a super admin join any app of a workspace they are logged in to', async () => {
      rows.user = { id: USER_ID, userType: 'instance' };
      rows.membership = null;

      await expect(service().authenticate(withCookie(HOST), { appId: APP_IN_A })).resolves.toMatchObject({
        userId: USER_ID,
      });
    });

    it.each(['', 'not-a-uuid', '../other'])('should refuse a malformed app id %p', async (appId) => {
      await expect(service().authenticate(withCookie(HOST), { appId })).resolves.toBeNull();
    });
  });
});
