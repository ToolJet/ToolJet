/**
 * @group platform
 *
 * Which requests may use the login cookie (src/helpers/login-cookie-origin.helper.ts). A request that may not is
 * handled as signed out: its login cookies are removed before any guard reads them.
 */
import { Request, Response } from 'express';
import {
  LoginCookieHeaders,
  LoginCookieVerdict,
  loginCookieOriginMiddleware,
  loginCookieVerdict,
  withoutLoginCookies,
} from 'src/helpers/login-cookie-origin.helper';

const TOOLJET = 'https://tooljet.example.com';
const fetchFrom = (secFetchSite: string, origin?: string): LoginCookieHeaders => ({
  method: 'POST',
  secFetchSite,
  secFetchMode: 'cors',
  secFetchDest: 'empty',
  origin,
});

describe('loginCookieVerdict', () => {
  const cases: [string, LoginCookieHeaders, LoginCookieVerdict][] = [
    ["ToolJet's own page calling the API", fetchFrom('same-origin'), { use: 'keep' }],
    ['a typed URL or bookmark', { method: 'GET', secFetchSite: 'none' }, { use: 'keep' }],
    [
      'a link from another site opening ToolJet in a tab',
      { method: 'GET', secFetchSite: 'cross-site', secFetchMode: 'navigate', secFetchDest: 'document' },
      { use: 'keep' },
    ],
    [
      'a form on another site posting to ToolJet',
      {
        method: 'POST',
        secFetchSite: 'cross-site',
        secFetchMode: 'navigate',
        secFetchDest: 'document',
        origin: 'https://evil.example',
      },
      { use: 'if-allowed', origin: 'https://evil.example' },
    ],
    ['a sandboxed page (null origin)', fetchFrom('cross-site', 'null'), { use: 'drop' }],
    [
      'a GET from a sandboxed page',
      { method: 'GET', secFetchSite: 'cross-site', secFetchMode: 'cors', secFetchDest: 'empty', origin: 'null' },
      { use: 'drop' },
    ],
    [
      'a sandboxed page on a ToolJet URL loading an image (Referer is a ToolJet URL)',
      { method: 'GET', secFetchSite: 'cross-site', secFetchMode: 'no-cors', secFetchDest: 'image', referer: TOOLJET },
      { use: 'drop' },
    ],
    [
      'another origin calling the API',
      fetchFrom('cross-site', 'https://other.example'),
      {
        use: 'if-allowed',
        origin: 'https://other.example',
      },
    ],
    [
      'the dev frontend on another port loading an image',
      {
        method: 'GET',
        secFetchSite: 'same-site',
        secFetchMode: 'no-cors',
        secFetchDest: 'image',
        referer: 'http://localhost:8082/applications/x',
      },
      { use: 'if-allowed', origin: 'http://localhost:8082' },
    ],
    [
      'a same-site request with no Origin and no Referer',
      { method: 'GET', secFetchSite: 'same-site', secFetchMode: 'no-cors', secFetchDest: 'image' },
      { use: 'drop' },
    ],
    ['an old browser calling from a null origin', { method: 'POST', origin: 'null' }, { use: 'drop' }],
    ['cURL or a server-to-server call', { method: 'POST' }, { use: 'keep' }],
  ];

  it.each(cases)('should decide for %s', (_, headers, verdict) => {
    expect(loginCookieVerdict(headers)).toEqual(verdict);
  });
});

describe('withoutLoginCookies', () => {
  it('should remove only the login cookies from a Cookie header', () => {
    expect(withoutLoginCookies('a=1; tj_auth_token=x; tj_oauth_viewer=y; b=2')).toBe('a=1; b=2');
  });
});

describe('loginCookieOriginMiddleware', () => {
  const run = async (headers: Record<string, string>, allowed: (origin: string) => Promise<boolean>) => {
    const req = {
      method: 'POST',
      path: '/api/data-queries/1/run',
      headers: { cookie: 'tj_auth_token=x; theme=dark', ...headers },
      cookies: { tj_auth_token: 'x', theme: 'dark' },
    } as unknown as Request;
    await new Promise<void>((resolve) => loginCookieOriginMiddleware(allowed)(req, {} as Response, () => resolve()));
    return { cookies: req.cookies, cookieHeader: req.headers.cookie };
  };
  const allowTooljet = async (origin: string) => origin === TOOLJET;

  it('should keep the cookie for an allowed origin', async () => {
    const result = await run({ 'sec-fetch-site': 'same-site', origin: TOOLJET }, allowTooljet);
    expect(result).toMatchObject({ cookies: { tj_auth_token: 'x' }, cookieHeader: 'tj_auth_token=x; theme=dark' });
  });

  it('should remove the login cookie, and keep the others, for a null origin', async () => {
    const result = await run({ 'sec-fetch-site': 'cross-site', origin: 'null' }, allowTooljet);
    expect(result).toEqual({ cookies: { theme: 'dark' }, cookieHeader: 'theme=dark' });
  });

  it('should remove the login cookie for an origin that is not allowed', async () => {
    const result = await run({ 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }, allowTooljet);
    expect(result.cookies).toEqual({ theme: 'dark' });
  });

  it('should remove the login cookie when the allow list cannot be read', async () => {
    const result = await run({ 'sec-fetch-site': 'cross-site', origin: TOOLJET }, () =>
      Promise.reject(new Error('db down'))
    );
    expect(result.cookies).toEqual({ theme: 'dark' });
  });
});
