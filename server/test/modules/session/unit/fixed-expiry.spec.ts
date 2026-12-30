jest.mock('@modules/mcp-oauth/service', () => ({ McpOAuthService: class {} }));
const manager = { find: jest.fn(), update: jest.fn() };
jest.mock('@helpers/database.helper', () => ({
  dbTransactionWrap: (operation) => operation(manager),
  getConnectionInstance: () => ({ manager }),
}));
jest.mock('@helpers/utils.helper', () => ({
  isHttpsEnabled: () => false,
  isSuperAdmin: () => false,
  applyCustomDomainCookieOptions: jest.fn(),
}));
jest.mock('@modules/request-context/service', () => ({ RequestContext: { currentContext: undefined } }));
jest.mock('@otel/tracing', () => ({ trackUserActivity: jest.fn(), extractAppIdFromPath: jest.fn() }));
import 'reflect-metadata';
import { SessionUtilService } from '@modules/session/util.service';

describe('validateUserSession, PAT sessions', () => {
  const inTen = () => new Date(Date.now() + 10 * 60 * 1000);
  const validate = async (options?: { fixedExpiry?: boolean }) => {
    const expiry = inTen();
    const session: any = {
      sessionType: 'pat',
      expiry,
      pat: { expiresAt: new Date(Date.now() + 86400000), sessionExpiryMinutes: 125 },
      user: {},
    };
    manager.find.mockResolvedValue([session]);
    manager.update.mockResolvedValue({});
    const util = Object.create(SessionUtilService.prototype);
    await util.validateUserSession('user-1', 'session-1', undefined, options);
    const [, , written] = manager.update.mock.lastCall;
    return { written, expiry };
  };

  it('extends an ordinary PAT session', async () => {
    const { written, expiry } = await validate();
    expect(written.expiry.getTime()).toBeGreaterThan(expiry.getTime());
  });

  it('leaves a fixed-expiry session where it is', async () => {
    const { written, expiry } = await validate({ fixedExpiry: true });
    expect(written.expiry).toBe(expiry);
  });
});
