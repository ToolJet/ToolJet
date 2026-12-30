/**
 * SessionUtilService lifetime unit tests
 *
 * Covers the optional absolute session lifetime, env var fallback, and the
 * user-agent change signal. Fully mocked, no database or Nest app.
 *
 * @group platform
 */
import { SessionType } from '@modules/external-apis/constants';

const mockManager = { findOne: jest.fn(), save: jest.fn() };
jest.mock('src/helpers/database.helper', () => ({
  dbTransactionWrap: jest.fn((cb: (manager: unknown) => Promise<unknown>) => cb(mockManager)),
}));
jest.mock('@otel/tracing', () => ({ trackUserActivity: jest.fn(), extractAppIdFromPath: jest.fn() }));

const mockRequestContext: { currentContext?: { req: { headers: Record<string, string> } } } = {};
jest.mock('@modules/request-context/service', () => ({ RequestContext: mockRequestContext }));

const MINUTE = 60_000;

type Env = Record<string, string | undefined>;

// Fresh module registry per call so the once-per-process warning state resets.
function buildService(env: Env) {
  let service: any;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { SessionUtilService } = require('@modules/session/util.service');
    const config = { get: (key: string) => env[key] };
    const organizationRepository = { touchLastAccessedAt: jest.fn() };
    service = new SessionUtilService(config, {}, organizationRepository, {}, {}, {}, {}, {}, {}, {});
  });
  return service;
}

const sessionRow = (overrides: Record<string, unknown> = {}) => ({
  id: 's1',
  sessionType: undefined,
  createdAt: new Date(),
  expiry: new Date(Date.now() + 60 * MINUTE),
  device: 'IP: 1.1.1.1 UA: Chrome/1',
  user: { passwordExpiry: null },
  ...overrides,
});

describe('SessionUtilService session lifetime', () => {
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    mockManager.findOne.mockReset();
    mockManager.save.mockReset().mockResolvedValue(undefined);
    mockRequestContext.currentContext = undefined;
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warnSpy.mockRestore());

  describe('getSessionExpiry', () => {
    it('should slide by the idle window when no absolute limit is set', () => {
      const service = buildService({ USER_SESSION_EXPIRY: '60' });
      const createdAt = new Date(Date.now() - 600 * MINUTE);
      const expiry = service.getSessionExpiry(null, createdAt);
      expect(expiry.getTime()).toBeCloseTo(Date.now() + 60 * MINUTE, -3);
    });

    it('should cap at createdAt plus the absolute limit when that is earlier', () => {
      const service = buildService({ USER_SESSION_EXPIRY: '600', USER_SESSION_ABSOLUTE_EXPIRY: '120' });
      const createdAt = new Date(Date.now() - 100 * MINUTE);
      const expiry = service.getSessionExpiry(null, createdAt);
      expect(expiry.getTime()).toBe(createdAt.getTime() + 120 * MINUTE);
    });

    it('should keep the idle window when it ends before the absolute limit', () => {
      const service = buildService({ USER_SESSION_EXPIRY: '30', USER_SESSION_ABSOLUTE_EXPIRY: '480' });
      const expiry = service.getSessionExpiry(null, new Date());
      expect(expiry.getTime()).toBeCloseTo(Date.now() + 30 * MINUTE, -3);
    });

    it('should pick the password expiry when it is the earliest bound', () => {
      const service = buildService({ USER_SESSION_EXPIRY: '600', USER_SESSION_ABSOLUTE_EXPIRY: '480' });
      const passwordExpiry = new Date(Date.now() + 5 * MINUTE);
      expect(service.getSessionExpiry(passwordExpiry, new Date())).toEqual(passwordExpiry);
    });

    it('should fall back to the default idle window and warn once on an invalid USER_SESSION_EXPIRY', () => {
      const service = buildService({ USER_SESSION_EXPIRY: 'abc' });
      const first = service.getSessionExpiry();
      service.getSessionExpiry();
      expect(Number.isNaN(first.getTime())).toBe(false);
      expect(first.getTime()).toBeCloseTo(Date.now() + 14400 * MINUTE, -3);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it('should ignore an invalid USER_SESSION_ABSOLUTE_EXPIRY and warn once', () => {
      const service = buildService({ USER_SESSION_ABSOLUTE_EXPIRY: '-5' });
      const createdAt = new Date(Date.now() - 100000 * MINUTE);
      const expiry = service.getSessionExpiry(null, createdAt);
      expect(expiry.getTime()).toBeCloseTo(Date.now() + 14400 * MINUTE, -3);
      service.getSessionExpiry(null, createdAt);
      expect(warnSpy).toHaveBeenCalledTimes(1);
    });

    it('should clamp an absurdly large limit to two years instead of producing an invalid date', () => {
      const service = buildService({ USER_SESSION_ABSOLUTE_EXPIRY: '1e13', USER_SESSION_EXPIRY: '1e13' });
      const expiry = service.getSessionExpiry(null, new Date());
      expect(Number.isNaN(expiry.getTime())).toBe(false);
      expect(expiry.getTime()).toBeCloseTo(Date.now() + 2 * 365 * 24 * 60 * MINUTE, -3);
      expect(warnSpy).toHaveBeenCalledTimes(2);
    });

    it('should keep a long idle window up to two years rather than falling back to the default', () => {
      const service = buildService({ USER_SESSION_EXPIRY: String(10 * 365 * 24 * 60) });
      expect(service.getSessionExpiry().getTime()).toBeCloseTo(Date.now() + 2 * 365 * 24 * 60 * MINUTE, -3);
    });

    it('should not include user data in warnings', () => {
      const service = buildService({ USER_SESSION_EXPIRY: 'abc' });
      service.getSessionExpiry();
      expect(String(warnSpy.mock.calls[0].join(' '))).not.toMatch(/IP:|UA:/);
    });
  });

  describe('validateUserSession', () => {
    it('should reject a session older than the absolute limit', async () => {
      const service = buildService({ USER_SESSION_ABSOLUTE_EXPIRY: '1' });
      mockManager.findOne.mockResolvedValue(sessionRow({ createdAt: new Date(Date.now() - 2 * MINUTE) }));
      await expect(service.validateUserSession('u1', 's1')).rejects.toMatchObject({ status: 401 });
    });

    it('should reject a token without a user or session id', async () => {
      const service = buildService({});
      await expect(service.validateUserSession(undefined, undefined)).rejects.toMatchObject({ status: 401 });
      expect(mockManager.findOne).not.toHaveBeenCalled();
    });

    it('should accept a session younger than the absolute limit and cap the extended expiry', async () => {
      const service = buildService({ USER_SESSION_EXPIRY: '600', USER_SESSION_ABSOLUTE_EXPIRY: '120' });
      const createdAt = new Date(Date.now() - 100 * MINUTE);
      const row = sessionRow({ createdAt });
      mockManager.findOne.mockResolvedValue(row);
      await service.validateUserSession('u1', 's1');
      expect(row.expiry.getTime()).toBe(createdAt.getTime() + 120 * MINUTE);
    });

    it('should leave old sessions alone when no absolute limit is set', async () => {
      const service = buildService({});
      mockManager.findOne.mockResolvedValue(sessionRow({ createdAt: new Date(Date.now() - 100000 * MINUTE) }));
      await expect(service.validateUserSession('u1', 's1')).resolves.toBeUndefined();
    });

    it('should not apply the absolute limit to PAT sessions', async () => {
      const service = buildService({ USER_SESSION_ABSOLUTE_EXPIRY: '1' });
      mockManager.findOne.mockResolvedValue(
        sessionRow({
          sessionType: SessionType.PAT,
          createdAt: new Date(Date.now() - 100 * MINUTE),
          pat: { expiresAt: new Date(Date.now() + 100 * MINUTE), sessionExpiryMinutes: 60 },
        })
      );
      await expect(service.validateUserSession('u1', 's1')).resolves.toBeUndefined();
    });

    it('should persist the extended expiry and lastLoggedIn', async () => {
      const service = buildService({});
      const row = sessionRow();
      mockManager.findOne.mockResolvedValue(row);
      await service.validateUserSession('u1', 's1');
      expect(mockManager.save).toHaveBeenCalledWith(row);
    });

    describe('user-agent change signal', () => {
      const ctx = (ua?: string) => ({ req: { headers: ua ? { 'user-agent': ua } : {} } });

      it('should warn once with the event name only and still succeed when the UA changed', async () => {
        const service = buildService({});
        mockRequestContext.currentContext = ctx('Firefox/2');
        mockManager.findOne.mockResolvedValue(sessionRow());
        await service.validateUserSession('u1', 's1');
        await service.validateUserSession('u1', 's1');
        const calls = warnSpy.mock.calls.filter((c) => String(c[0]).includes('session_ua_changed'));
        expect(calls).toHaveLength(1);
        expect(calls[0]).toEqual(['session_ua_changed']);
      });

      it('should stay silent when the UA matches', async () => {
        const service = buildService({});
        mockRequestContext.currentContext = ctx('Chrome/1');
        mockManager.findOne.mockResolvedValue(sessionRow());
        await service.validateUserSession('u1', 's1');
        expect(warnSpy).not.toHaveBeenCalled();
      });

      it('should not throw without a request context', async () => {
        const service = buildService({});
        mockManager.findOne.mockResolvedValue(sessionRow());
        await expect(service.validateUserSession('u1', 's1')).resolves.toBeUndefined();
        expect(warnSpy).not.toHaveBeenCalled();
      });

      it('should stay silent when the request has no UA or the stored UA is unknown', async () => {
        const service = buildService({});
        mockRequestContext.currentContext = ctx(undefined);
        mockManager.findOne.mockResolvedValue(sessionRow());
        await service.validateUserSession('u1', 's1');
        mockRequestContext.currentContext = ctx('Firefox/2');
        mockManager.findOne.mockResolvedValue(sessionRow({ device: 'unknown' }));
        await service.validateUserSession('u1', 's1');
        expect(warnSpy).not.toHaveBeenCalled();
      });
    });
  });
});
