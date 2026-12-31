import { InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { AllExceptionsFilter } from '@modules/app/filters/all-exceptions-filter';
import { queryBindsCredentials, sanitizeOAuthRequest, sanitizeOAuthUrl, sanitizeSentryEvent } from '@otel/sanitize';

const token = 'Q2xhdWRlIHdhcyBoZXJlIGFuZCBsZWZ0IGEgdG9rZW4x';
const sig = 'a'.repeat(64);

/** @group platform */
describe('request log redaction for storage links', () => {
  it('hides a public link token and a signed link signature in logged URLs', () => {
    expect([
      sanitizeOAuthUrl(`/api/storage/public/${token}`),
      sanitizeOAuthUrl(`https://tooljet.example/api/storage/public/${token}`),
      sanitizeOAuthUrl(
        `/api/storage/signed/11111111-1111-4111-8111-111111111111/ZG9jcy9hLnBkZg?exp=1800000000&sig=${sig}`
      ),
      sanitizeOAuthUrl(`/API/Storage/Public/${token}`),
      sanitizeOAuthUrl('/api/storage/files/content?key=docs/a.pdf'),
    ]).toEqual([
      '/api/storage/public/[REDACTED]',
      'https://tooljet.example/api/storage/public/[REDACTED]',
      '/api/storage/signed/11111111-1111-4111-8111-111111111111/ZG9jcy9hLnBkZg',
      '/API/Storage/Public/[REDACTED]',
      '/api/storage/files/content?key=docs/a.pdf',
    ]);
  });

  it('hides the values bound to queries on the storage tables in database trace spans', () => {
    expect(
      [
        'SELECT * FROM "storage_public_files" WHERE "token" = $1',
        'INSERT INTO storage_connections (organization_id) VALUES ($1)',
        'SELECT * FROM "storage_settings" WHERE "organization_id" = $1',
        'SELECT * FROM "data_sources" WHERE "kind" = $1',
      ].map(queryBindsCredentials)
    ).toEqual([true, true, true, false]);
  });

  it('hides them in the logged request params and query', () => {
    const publicReq = sanitizeOAuthRequest({ url: `/api/storage/public/${token}`, params: { token }, query: {} });
    const signedReq = sanitizeOAuthRequest({
      url: `/api/storage/signed/x/eQ?exp=1&sig=${sig}`,
      params: { organizationId: 'x', encodedKey: 'eQ' },
      query: { exp: '1', sig },
    });

    expect(JSON.stringify([publicReq, signedReq])).not.toMatch(new RegExp(`${token}|${sig}`));
    expect(signedReq).toMatchObject({
      params: { organizationId: 'x', encodedKey: 'eQ' },
      query: { exp: '1', sig: '[REDACTED]' },
    });
  });

  describe('Sentry error events', () => {
    it('hides the token and signature in the request an event carries', () => {
      const events = [
        { request: { url: `https://tooljet.example/api/storage/public/${token}`, query_string: '' } },
        {
          request: {
            url: `https://tooljet.example/api/storage/signed/x?exp=1&sig=${sig}`,
            query_string: `exp=1&sig=${sig}`,
            headers: { referer: `https://tooljet.example/api/storage/public/${token}` },
          },
        },
        { request: { url: '/api/storage/signed/x', query_string: { exp: '1', sig } } },
      ].map((event) => sanitizeSentryEvent(event));

      expect(JSON.stringify(events)).not.toMatch(new RegExp(`${token}|${sig}`));
      expect(events[1].request).toMatchObject({
        url: 'https://tooljet.example/api/storage/signed/x',
        query_string: 'exp=1&sig=%5BREDACTED%5D',
      });
    });

    it('drops the body of a storage request, which can hold the secret access key', () => {
      const [saved, other] = [
        { request: { url: 'https://tooljet.example/api/storage/connection', data: '{"secretAccessKey":"synthetic"}' } },
        { request: { url: 'https://tooljet.example/api/apps', data: '{"name":"Clinic"}' } },
      ].map((event) => sanitizeSentryEvent(event));
      // An app's upload query sends the file inside the query run's own request.
      const runs = [
        'https://tooljet.example/api/data-queries/q1/versions/v1/run/e1',
        'https://tooljet.example/api/data-queries/q1/run',
        '/api/data-queries/q1/versions/v1/run?x=1',
      ].map((url) => sanitizeSentryEvent({ request: { url, data: '{"file":{"base64Data":"JVBERi0="}}' } }).request);

      expect([saved.request, other.request]).toEqual([
        { url: 'https://tooljet.example/api/storage/connection' },
        { url: 'https://tooljet.example/api/apps', data: '{"name":"Clinic"}' },
      ]);
      expect(runs.map((request) => 'data' in request)).toEqual([false, false, false]);
    });

    it('leaves an event without a request alone', () => {
      const event = { message: 'boom' };

      expect(sanitizeSentryEvent(event)).toBe(event);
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
      // The lookup binds the token as a query parameter, and a failed query carries its parameters.
      [
        'a database error',
        () => new QueryFailedError('SELECT 1 WHERE public_token = $1', [token], new Error('connection terminated')),
      ],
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
      [
        'a database error',
        () => new QueryFailedError('SELECT 1 WHERE id = $1', [sig], new Error('connection terminated')),
      ],
    ])('keeps a signed link signature out of the log on %s', (_label, makeError) => {
      const logged = loggedRequestFor(`/api/storage/signed/x?exp=1800000000&sig=${sig}`, makeError());

      expect(logged).toMatchObject({ url: '/api/storage/signed/x', headers: { referer: '/api/storage/signed/x' } });
      expect(JSON.stringify(logged)).not.toContain(sig);
    });

    it('logs other URLs, and the parameters of their failed queries, unchanged', () => {
      const logged = loggedRequestFor('/api/apps/1', new QueryFailedError('SELECT $1', ['app-1'], new Error('x')));
      expect(logged).toMatchObject({ url: '/api/apps/1', exception: { parameters: ['app-1'] } });
    });
  });
});
