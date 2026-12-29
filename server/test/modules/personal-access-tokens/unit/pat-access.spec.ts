/**
 * PatAuthGuard live-access check and PatScopeInterceptor embed-session app pin.
 *
 * @group platform
 */
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { of } from 'rxjs';

const mockManager = { findOne: jest.fn(), exists: jest.fn(), update: jest.fn() };
jest.mock('@helpers/database.helper', () => ({
  dbTransactionWrap: jest.fn((cb: (manager: unknown) => Promise<unknown>) => cb(mockManager)),
}));

import { PatAuthGuard } from '@modules/personal-access-tokens/guards/pat-auth.guard';
import { PatScopeInterceptor } from '@modules/personal-access-tokens/interceptors/pat-scope.interceptor';
import { PAT_TOKEN_PREFIX } from '@modules/personal-access-tokens/constants';

const APP_A = '11111111-1111-4111-8111-111111111111';
const APP_B = '22222222-2222-4222-8222-222222222222';

describe('PatAuthGuard', () => {
  const context = (request: object) => ({ switchToHttp: () => ({ getRequest: () => request }) }) as never;
  const request = () => ({ headers: { authorization: `Bearer ${PAT_TOKEN_PREFIX}abc` } });
  const pat = (userStatus: string) => ({
    id: 'p1',
    userId: 'u1',
    organizationId: 'o1',
    expiresAt: new Date(Date.now() + 60000),
    user: { id: 'u1', status: userStatus },
  });

  beforeEach(() => {
    Object.values(mockManager).forEach((fn) => fn.mockReset());
    mockManager.exists.mockResolvedValue(true);
  });

  it('should accept a token whose owner is an active member', async () => {
    mockManager.findOne.mockResolvedValue(pat('active'));
    await expect(new PatAuthGuard().canActivate(context(request()))).resolves.toBe(true);
  });

  it('should reject a token whose owner lost workspace membership', async () => {
    mockManager.findOne.mockResolvedValue(pat('active'));
    mockManager.exists.mockResolvedValue(false);
    await expect(new PatAuthGuard().canActivate(context(request()))).rejects.toBeInstanceOf(UnauthorizedException);
    expect(mockManager.update).not.toHaveBeenCalled();
  });

  it('should reject a token for an archived workspace', async () => {
    mockManager.findOne.mockResolvedValue(pat('active'));
    mockManager.exists.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(new PatAuthGuard().canActivate(context(request()))).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('should reject a token whose owner is archived', async () => {
    mockManager.findOne.mockResolvedValue(pat('archived'));
    await expect(new PatAuthGuard().canActivate(context(request()))).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('PatScopeInterceptor embed sessions', () => {
  const interceptor = new PatScopeInterceptor({ get: jest.fn() } as never);
  const run = (request: object) =>
    interceptor.intercept(
      {
        getType: () => 'http',
        switchToHttp: () => ({ getRequest: () => request }),
        getClass: () => class {},
        getHandler: () => () => undefined,
      } as never,
      { handle: () => of('ok') }
    );
  const embedUser = { isPATLogin: true, patScope: 'app', patAppId: APP_A };

  it('should allow an embed session on its own app', () => {
    expect(() => run({ user: embedUser, method: 'POST', originalUrl: `/api/apps/${APP_A}/versions` })).not.toThrow();
  });

  it('should deny an embed session on another app', () => {
    expect(() => run({ user: embedUser, method: 'GET', originalUrl: `/api/apps/${APP_B}` })).toThrow(
      ForbiddenException
    );
  });

  it('should deny when the guards resolved a different app', () => {
    expect(() => run({ user: embedUser, method: 'GET', originalUrl: '/api/x', tj_app: { id: APP_B } })).toThrow(
      ForbiddenException
    );
  });

  it('should allow a module app the guards resolved while the session runs its parent app', () => {
    expect(() =>
      run({ user: embedUser, method: 'GET', originalUrl: '/api/x', tj_app: { id: APP_B, type: 'module' } })
    ).not.toThrow();
  });

  it('should leave routes without an app id alone', () => {
    expect(() => run({ user: embedUser, method: 'POST', originalUrl: '/api/data-queries/q1/run' })).not.toThrow();
  });
});
