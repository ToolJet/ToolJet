/**
 * @group platform
 *
 * Which viewer pages are served sandboxed (src/helpers/viewer-isolation.helper.ts): a public app's page, unless a
 * signed-in member of the app's workspace opens it. Anything unconfirmed is sandboxed.
 */
import { Request, Response } from 'express';
import {
  VIEWER_SANDBOX_CSP,
  mustIsolateViewer,
  viewerAppSlug,
  viewerIsolationMiddleware,
  ViewerIsolationDeps,
} from 'src/helpers/viewer-isolation.helper';

describe('viewerAppSlug', () => {
  it.each([
    ['/applications/my-app', '', 'my-app'],
    ['/applications/my-app/page-1', '', 'my-app'],
    ['/applications/my-app/versions/v1/environments/e1', '', 'my-app'],
    ['/applications/my%20app', '', 'my app'],
    ['/tooljet/applications/my-app', '/tooljet/', 'my-app'],
  ])('should find the app in %s', (path, subPath, slug) => {
    expect(viewerAppSlug(path, subPath)).toBe(slug);
  });

  it.each([
    ['/applications/my-app/login'],
    ['/applications/my-app/signup'],
    ['/applications/my-app/forgot-password'],
    ['/applications/my-app/reset-password/token'],
    ['/acme/apps'],
    ['/applications/'],
    ['/api/applications/my-app'],
  ])('should not treat %s as an app page', (path) => {
    expect(viewerAppSlug(path)).toBeUndefined();
  });

  it('should ignore an app path outside the sub path', () => {
    expect(viewerAppSlug('/applications/my-app', '/tooljet')).toBeUndefined();
  });
});

describe('mustIsolateViewer', () => {
  const ACME = 'acme-id';
  const deps = (app: Awaited<ReturnType<ViewerIsolationDeps['findApp']>>, members: string[] = []) => ({
    findApp: jest.fn().mockResolvedValue(app),
    isMember: jest.fn(async (token: string) => members.includes(token)),
  });

  it('should sandbox a public app for a signed-out visitor', async () => {
    expect(await mustIsolateViewer(deps({ isPublic: true, organizationId: ACME }), 'app', undefined)).toBe(true);
  });

  it('should sandbox a public app for someone who is not a member', async () => {
    const d = deps({ isPublic: true, organizationId: ACME }, ['member-token']);
    expect(await mustIsolateViewer(d, 'app', 'other-token')).toBe(true);
    expect(d.isMember).toHaveBeenCalledWith('other-token', ACME);
  });

  it('should not sandbox a public app for a member', async () => {
    const d = deps({ isPublic: true, organizationId: ACME }, ['member-token']);
    expect(await mustIsolateViewer(d, 'app', 'member-token')).toBe(false);
  });

  it('should not sandbox a private app or an unknown slug', async () => {
    expect(await mustIsolateViewer(deps({ isPublic: false, organizationId: ACME }), 'app', undefined)).toBe(false);
    expect(await mustIsolateViewer(deps(null), 'missing', 'token')).toBe(false);
  });

  it('should sandbox when the check fails', async () => {
    const failing = { findApp: jest.fn().mockRejectedValue(new Error('db down')), isMember: jest.fn() };
    expect(await mustIsolateViewer(failing, 'app', 'token')).toBe(true);
    const failingMembership = {
      findApp: jest.fn().mockResolvedValue({ isPublic: true, organizationId: ACME }),
      isMember: jest.fn().mockRejectedValue(new Error('db down')),
    };
    expect(await mustIsolateViewer(failingMembership, 'app', 'token')).toBe(true);
  });
});

describe('viewerIsolationMiddleware', () => {
  const page = async (path: string, isolate: boolean, extraHeaders: Record<string, string> = {}) => {
    const headers: Record<string, string | string[]> = {
      'Content-Security-Policy': "default-src 'self'",
    };
    const res = {
      getHeader: (name: string) => headers[name],
      setHeader: (name: string, value: string) => (headers[name] = value),
      vary: (name: string) => (headers.Vary = name),
    } as unknown as Response;
    const req = {
      method: 'GET',
      path,
      headers: { 'sec-fetch-dest': 'document', ...extraHeaders },
      cookies: {},
    } as unknown as Request;
    const deps = {
      findApp: jest.fn().mockResolvedValue({ isPublic: isolate, organizationId: 'o' }),
      isMember: jest.fn(),
    };
    await new Promise<void>((resolve) => viewerIsolationMiddleware(deps)(req, res, () => resolve()));
    return headers;
  };

  it("should add sandbox to helmet's policy and keep the page out of shared caches", async () => {
    expect(await page('/applications/app', true)).toMatchObject({
      'Content-Security-Policy': `default-src 'self'; ${VIEWER_SANDBOX_CSP}`,
      'Cache-Control': 'private, no-cache',
      Vary: 'Cookie',
    });
  });

  it('should leave a page that needs no sandbox as it is', async () => {
    expect((await page('/applications/app', false))['Content-Security-Policy']).toBe("default-src 'self'");
  });

  it('should leave requests other than page loads alone', async () => {
    const headers = await page('/applications/app', true, { 'sec-fetch-dest': 'script' });
    expect(headers).toEqual({ 'Content-Security-Policy': "default-src 'self'" });
  });
});
