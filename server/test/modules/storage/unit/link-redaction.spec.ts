import { InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { AllExceptionsFilter } from '@modules/app/filters/all-exceptions-filter';
import { isUntracedRequestUrl, sanitizeOAuthRequest, sanitizeOAuthUrl } from '@otel/sanitize';

const token = 'Q2xhdWRlIHdhcyBoZXJlIGFuZCBsZWZ0IGEgdG9rZW4x';
const sig = 'a'.repeat(64);

/** @group platform */
describe('request log redaction for storage links', () => {
  it('hides a public link token and a signed link signature in logged URLs', () => {
    expect([
      sanitizeOAuthUrl(`/api/storage/public/${token}`),
      sanitizeOAuthUrl(`https://tooljet.example/api/storage/public/${token}`),
      sanitizeOAuthUrl(`/api/storage/signed/11111111-1111-4111-8111-111111111111?exp=1800000000&sig=${sig}`),
      sanitizeOAuthUrl(`/API/Storage/Public/${token}`),
      sanitizeOAuthUrl('/api/storage/objects/11111111-1111-4111-8111-111111111111/content'),
    ]).toEqual([
      '/api/storage/public/[REDACTED]',
      'https://tooljet.example/api/storage/public/[REDACTED]',
      '/api/storage/signed/11111111-1111-4111-8111-111111111111',
      '/API/Storage/Public/[REDACTED]',
      '/api/storage/objects/11111111-1111-4111-8111-111111111111/content',
    ]);
  });

  it('hides them in the logged request params and query', () => {
    const publicReq = sanitizeOAuthRequest({ url: `/api/storage/public/${token}`, params: { token }, query: {} });
    const signedReq = sanitizeOAuthRequest({
      url: `/api/storage/signed/x?exp=1&sig=${sig}`,
      params: { objectId: 'x' },
      query: { exp: '1', sig },
    });

    expect(JSON.stringify([publicReq, signedReq])).not.toMatch(new RegExp(`${token}|${sig}`));
    expect(signedReq).toMatchObject({ params: { objectId: 'x' }, query: { exp: '1', sig: '[REDACTED]' } });
  });

  it('keeps storage links out of HTTP traces, whatever the case, and still traces other routes', () => {
    expect({
      public: isUntracedRequestUrl(`/api/storage/public/${token}`),
      signed: isUntracedRequestUrl(`/api/storage/signed/x?exp=1&sig=${sig}`),
      publicMixedCase: isUntracedRequestUrl(`/API/Storage/PUBLIC/${token}`),
      signedMixedCase: isUntracedRequestUrl(`/Api/STORAGE/Signed/x?exp=1&sig=${sig}`),
      health: isUntracedRequestUrl('/api/health'),
      mcpOauth: isUntracedRequestUrl('/api/mcp-oauth/token'),
      download: isUntracedRequestUrl('/api/storage/objects/x/content'),
      settings: isUntracedRequestUrl('/api/storage/settings'),
      missing: isUntracedRequestUrl(undefined),
    }).toEqual({
      public: true,
      signed: true,
      publicMixedCase: true,
      signedMixedCase: true,
      health: true,
      mcpOauth: true,
      download: false,
      settings: false,
      missing: false,
    });
  });

  describe('exception logs', () => {
    function loggedRequestFor(url: string, exception: Error) {
      const logger = { error: jest.fn() } as any;
      const response = { status: jest.fn(), json: jest.fn() };
      response.status.mockReturnValue(response);
      const host = {
        switchToHttp: () => ({
          getResponse: () => response,
          getRequest: () => ({ method: 'GET', url, headers: { referer: url } }),
        }),
      } as any;
      new AllExceptionsFilter(logger).catch(exception, host);
      return logger.error.mock.calls[0][0];
    }

    it.each([
      ['a 404', () => new NotFoundException()],
      ['a 500', () => new InternalServerErrorException('db timeout')],
    ])('keeps a public link token out of the log on %s', (_label, makeError) => {
      const logged = loggedRequestFor(`/api/storage/public/${token}`, makeError());

      expect(logged).toMatchObject({
        url: '/api/storage/public/[REDACTED]',
        headers: { referer: '/api/storage/public/[REDACTED]' },
      });
      expect(JSON.stringify(logged)).not.toContain(token);
    });

    it.each([
      ['a 404', () => new NotFoundException()],
      ['a 500', () => new InternalServerErrorException('db timeout')],
    ])('keeps a signed link signature out of the log on %s', (_label, makeError) => {
      const logged = loggedRequestFor(`/api/storage/signed/x?exp=1800000000&sig=${sig}`, makeError());

      expect(logged).toMatchObject({ url: '/api/storage/signed/x', headers: { referer: '/api/storage/signed/x' } });
      expect(JSON.stringify(logged)).not.toContain(sig);
    });

    it('logs other URLs unchanged', () => {
      expect(loggedRequestFor('/api/apps/1', new NotFoundException()).url).toBe('/api/apps/1');
    });
  });
});
