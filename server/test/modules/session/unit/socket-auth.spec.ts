/**
 * SessionUtilService.authenticateSocket and the websocket origin rule. Fully mocked.
 *
 * @group platform
 */
import { isTrustedWsOrigin, WsOriginPolicy } from '@helpers/bootstrap.helper';

const mockManager = { findOne: jest.fn(), exists: jest.fn() };
jest.mock('src/helpers/database.helper', () => ({
  dbTransactionWrap: jest.fn((cb: (manager: unknown) => Promise<unknown>) => cb(mockManager)),
}));
jest.mock('@otel/tracing', () => ({ trackUserActivity: jest.fn(), extractAppIdFromPath: jest.fn() }));
jest.mock('@modules/request-context/service', () => ({ RequestContext: {} }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { SessionUtilService } = require('@modules/session/util.service');

const payload = { sessionId: 's1', username: 'u1', sub: 'a@b.c', organizationIds: ['o1'] };

const build = (overrides: { verifyToken?: jest.Mock; validate?: jest.Mock } = {}) => {
  const service = new SessionUtilService({ get: () => undefined }, {}, {}, {}, {}, {}, {}, {}, {}, {});
  service.verifyToken = overrides.verifyToken ?? jest.fn().mockReturnValue(payload);
  service.validateUserSession = overrides.validate ?? jest.fn().mockResolvedValue(undefined);
  return service;
};
const cookie = 'a=b; tj_auth_token=tok; app_id=x';

describe('SessionUtilService.authenticateSocket', () => {
  beforeEach(() => {
    mockManager.findOne.mockReset().mockResolvedValue({ id: 'app1', organizationId: 'o1' });
    mockManager.exists.mockReset().mockResolvedValue(true);
  });

  it('should return the payload for a valid token and live session', async () => {
    await expect(build().authenticateSocket(cookie)).resolves.toEqual(payload);
  });

  it('should reject a missing cookie header or token', async () => {
    await expect(build().authenticateSocket(undefined)).resolves.toBeNull();
    await expect(build().authenticateSocket('a=b')).resolves.toBeNull();
  });

  it('should reject a token with a bad signature', async () => {
    const verifyToken = jest.fn(() => {
      throw new Error('invalid signature');
    });
    await expect(build({ verifyToken }).authenticateSocket(cookie)).resolves.toBeNull();
  });

  it('should reject a deleted or expired session', async () => {
    const validate = jest.fn().mockRejectedValue(new Error('gone'));
    await expect(build({ validate }).authenticateSocket(cookie)).resolves.toBeNull();
  });

  it('should reject PAT and app-pinned sessions even without an app id', async () => {
    const pat = build({ verifyToken: jest.fn().mockReturnValue({ ...payload, isPATLogin: true }) });
    const pinned = build({ verifyToken: jest.fn().mockReturnValue({ ...payload, appId: 'app1' }) });
    await expect(pat.authenticateSocket(cookie)).resolves.toBeNull();
    await expect(pinned.authenticateSocket(cookie)).resolves.toBeNull();
  });

  describe('with an app id', () => {
    it('should accept an active member of the app workspace', async () => {
      await expect(build().authenticateSocket(cookie, 'app1')).resolves.toEqual(payload);
    });

    it('should reject an empty app id', async () => {
      await expect(build().authenticateSocket(cookie, '')).resolves.toBeNull();
    });

    it('should reject an unknown app', async () => {
      mockManager.findOne.mockResolvedValue(null);
      await expect(build().authenticateSocket(cookie, 'app1')).resolves.toBeNull();
    });

    it('should reject an app in a workspace missing from the token', async () => {
      mockManager.findOne.mockResolvedValue({ id: 'app1', organizationId: 'other' });
      await expect(build().authenticateSocket(cookie, 'app1')).resolves.toBeNull();
    });

    it('should reject a member who is not active', async () => {
      mockManager.exists.mockResolvedValue(false);
      await expect(build().authenticateSocket(cookie, 'app1')).resolves.toBeNull();
    });

    it('should reject app-pinned and PAT sessions', async () => {
      const pinned = jest.fn().mockReturnValue({ ...payload, appId: 'app1' });
      await expect(build({ verifyToken: pinned }).authenticateSocket(cookie, 'app1')).resolves.toBeNull();
      const verifyToken = jest.fn().mockReturnValue({ ...payload, isPATLogin: true });
      await expect(build({ verifyToken }).authenticateSocket(cookie, 'app1')).resolves.toBeNull();
    });
  });
});

describe('isTrustedWsOrigin', () => {
  const policy = (overrides: Partial<WsOriginPolicy> = {}): WsOriginPolicy => ({
    tooljetHost: 'https://app.example.com',
    getCustomDomainOrigins: async () => new Set(['https://custom.example.org']),
    ...overrides,
  });
  const check = (origin: string | undefined, p = policy(), host = 'internal:3000') =>
    isTrustedWsOrigin(origin, host, p);

  it('should allow the ToolJet host', async () => {
    await expect(check('https://app.example.com')).resolves.toBe(true);
  });

  it('should allow the host the request itself arrived on', async () => {
    await expect(check('http://10.0.0.5:3000', policy(), '10.0.0.5:3000')).resolves.toBe(true);
  });

  it('should allow an active custom domain', async () => {
    await expect(check('https://custom.example.org')).resolves.toBe(true);
  });

  it('should allow a missing Origin and refuse the literal null origin', async () => {
    await expect(check(undefined)).resolves.toBe(true);
    await expect(check('null')).resolves.toBe(false);
  });

  it('should refuse a foreign origin, including a sibling subdomain', async () => {
    await expect(check('https://evil.example.net')).resolves.toBe(false);
    await expect(check('https://evil.example.com')).resolves.toBe(false);
  });

  it('should refuse a malformed origin and survive a missing TOOLJET_HOST', async () => {
    await expect(check('not a url')).resolves.toBe(false);
    await expect(check('https://x.example.net', policy({ tooljetHost: undefined }))).resolves.toBe(false);
  });
});
