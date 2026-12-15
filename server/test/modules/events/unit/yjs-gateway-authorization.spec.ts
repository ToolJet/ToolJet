/// <reference types="jest" />
/**
 * The Yjs room for an app is joined only by a user who can edit that app: a live session, active
 * membership of the app's workspace, and edit permission on the app - the rule the app-edit HTTP
 * routes apply. Otherwise the socket closes with 4000 (the client's do-not-reconnect code).
 */
import { UnauthorizedException } from '@nestjs/common';
import { MODULES } from '@modules/app/constants/modules';

const setupWSConnection = jest.fn();
jest.mock('y-websocket/bin/utils', () => ({ setupWSConnection: (...args: unknown[]) => setupWSConnection(...args) }));

const findApp = jest.fn();
jest.mock('../../../../src/helpers/database.helper', () => ({
  dbTransactionWrap: jest.fn().mockImplementation(async (cb: (manager: unknown) => Promise<unknown>) => {
    return cb({ findOne: findApp });
  }),
}));

import { YjsGateway } from '@modules/events/yjs.gateway';

type Ctor = ConstructorParameters<typeof YjsGateway>;
type Authenticate = { authenticate(connection: unknown, request: unknown): Promise<void> | void };

const APP_ID = '0b8f5d0e-2a4c-4f7e-9f61-3a1d2c4b5e6f';
const WORKSPACE_ID = '7c2e9a14-5b3d-4e8f-a1c6-9d0e2f3b4a5c';
const OTHER_WORKSPACE_ID = 'e4d3c2b1-a098-4765-8432-10fedcba9876';
const USER_ID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

/** @group platform */
describe('YjsGateway', () => {
  const verifyToken = jest.fn();
  const validateUserSession = jest.fn();
  const findByEmail = jest.fn();
  const resourceActionsPermission = jest.fn();
  const transactionLogger = { log: jest.fn(), error: jest.fn() };

  const connection = () => ({ close: jest.fn(), pause: jest.fn(), resume: jest.fn(), readyState: 1 });
  const handshake = (appId = APP_ID) => ({ headers: { cookie: `tj_auth_token=signed.jwt; app_id=${appId}` } });

  let gateway: YjsGateway;
  const join = async (conn: ReturnType<typeof connection>, appId?: string) =>
    (gateway as unknown as Authenticate).authenticate(conn, handshake(appId));

  const noPermissions = { isAdmin: false, isSuperAdmin: false };

  beforeEach(() => {
    jest.clearAllMocks();
    gateway = new YjsGateway(
      { verifyToken, validateUserSession } as unknown as Ctor[0],
      transactionLogger as unknown as Ctor[1]
    );
    // Property-injected, so the EE subclass keeps its constructor.
    Object.assign(gateway, {
      userRepository: { findByEmail },
      abilityService: { resourceActionsPermission },
    });

    verifyToken.mockReturnValue({
      sub: 'builder@tooljet.io',
      username: USER_ID,
      sessionId: 's1',
      organizationIds: [WORKSPACE_ID],
    });
    validateUserSession.mockResolvedValue(undefined);
    findApp.mockResolvedValue({ id: APP_ID, organizationId: WORKSPACE_ID, type: 'front-end' });
    findByEmail.mockResolvedValue({ id: USER_ID, email: 'builder@tooljet.io' });
    resourceActionsPermission.mockResolvedValue({
      ...noPermissions,
      [MODULES.APP]: { isAllEditable: false, editableAppsId: [APP_ID] },
    });
  });

  const expectRefused = (conn: ReturnType<typeof connection>) => {
    expect(conn.close).toHaveBeenCalledWith(4000);
    expect(setupWSConnection).not.toHaveBeenCalled();
  };

  describe('WS /yjs | Join an app room', () => {
    it('should join the room of an app the builder can edit', async () => {
      const conn = connection();
      await join(conn);

      expect(setupWSConnection).toHaveBeenCalledWith(conn, expect.anything(), { docName: APP_ID });
      expect(conn.close).not.toHaveBeenCalled();
    });

    it('should join any app for a workspace admin', async () => {
      resourceActionsPermission.mockResolvedValue({ ...noPermissions, isAdmin: true });
      const conn = connection();
      await join(conn);

      expect(setupWSConnection).toHaveBeenCalledTimes(1);
    });

    it("should check a module against the builder's module permissions", async () => {
      findApp.mockResolvedValue({ id: APP_ID, organizationId: WORKSPACE_ID, type: 'module' });
      resourceActionsPermission.mockResolvedValue({
        ...noPermissions,
        [MODULES.MODULES]: { isAllEditable: false, editableAppsId: [APP_ID] },
      });
      const conn = connection();
      await join(conn);

      expect(resourceActionsPermission).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: WORKSPACE_ID }),
        { organizationId: WORKSPACE_ID, resources: [{ resource: MODULES.MODULES }] }
      );
      expect(setupWSConnection).toHaveBeenCalledTimes(1);
    });

    it('should refuse a user without edit permission on the app', async () => {
      resourceActionsPermission.mockResolvedValue({
        ...noPermissions,
        [MODULES.APP]: { isAllEditable: false, editableAppsId: [], isAllViewable: true },
      });
      const conn = connection();
      await join(conn);

      expectRefused(conn);
    });

    it("should refuse an app in a workspace the token isn't signed in to", async () => {
      findApp.mockResolvedValue({ id: APP_ID, organizationId: OTHER_WORKSPACE_ID, type: 'front-end' });
      const conn = connection();
      await join(conn);

      expectRefused(conn);
    });

    it("should refuse a user who isn't an active member of the app's workspace", async () => {
      findByEmail.mockResolvedValue(undefined);
      const conn = connection();
      await join(conn);

      expectRefused(conn);
    });

    it('should refuse a session that has ended', async () => {
      validateUserSession.mockRejectedValue(new UnauthorizedException());
      const conn = connection();
      await join(conn);

      expectRefused(conn);
    });

    it('should refuse an app that does not exist', async () => {
      findApp.mockResolvedValue(null);
      const conn = connection();
      await join(conn);

      expectRefused(conn);
    });

    it('should refuse an app_id that is not an app id', async () => {
      const conn = connection();
      await join(conn, 'not-a-uuid');

      expectRefused(conn);
    });

    it('should refuse a token that fails verification', async () => {
      verifyToken.mockImplementation(() => {
        throw new Error('invalid signature');
      });
      const conn = connection();
      await join(conn);

      expectRefused(conn);
    });
  });
});
