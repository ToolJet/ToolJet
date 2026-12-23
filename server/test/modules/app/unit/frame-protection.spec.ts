import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { setSecurityHeaders } from '@helpers/bootstrap.helper';
import { setComponentAssetFrameHeaders } from '@helpers/frame-protection';
import { join } from 'path';
import * as supertest from 'supertest';

jest.mock('@helpers/utils.helper', () => ({}));

const embedOrigins = JSON.stringify({
  'public-app': ['https://portal.example.com', 'https://partner.example.com:8443'],
  'old app': ['https://portal.example.com'],
  'invalid-app': ['*', 'https://*.example.com', 'https://example.com/path', 'https://example.com;script-src'],
});

describe('document frame protection', () => {
  let app: NestExpressApplication;

  let viewerPrefix: string;

  async function configure(settings: Record<string, string> = {}) {
    viewerPrefix = `${(settings.SUB_PATH ?? '').replace(/\/$/, '')}/applications/`;
    const module = await Test.createTestingModule({}).compile();
    app = module.createNestApplication<NestExpressApplication>();
    const config = new ConfigService({
      TOOLJET_HOST: 'https://tooljet.example.com',
      SUB_PATH: '',
      APP_EMBED_ALLOWED_ORIGINS: '',
      DISABLE_APP_EMBED: 'false',
      ...settings,
    });
    setSecurityHeaders(app, config, {
      log: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    });
    app.use((_req, res) => res.type('html').send('<title>ToolJet</title>'));
    await app.init();
  }

  afterEach(async () => {
    await app?.close();
  });

  async function expectPolicy(path: string, ancestors: string) {
    const { headers } = await supertest(app.getHttpServer()).get(path).expect(200);
    // Released-app pages that no other origin may frame stay frameable by this origin: version compare uses them.
    const sameOrigin = ancestors === "'none'" && path.startsWith(viewerPrefix);
    const expected = sameOrigin ? "'self'" : ancestors;
    expect(headers['content-security-policy'].split(';')).toContain(`frame-ancestors ${expected}`);
    expect(headers['content-security-policy']).toContain('script-src ');
    if (sameOrigin) expect(headers['x-frame-options']).toBe('SAMEORIGIN');
    else if (ancestors === "'none'") expect(headers['x-frame-options']).toBe('DENY');
  }

  test.each(['/', '/login', '/workspace', '/workspace/apps/public-app', '/applications/public-app', '/mcp/consent'])(
    'rejects framing by default at %s',
    async (path) => {
      await configure();
      await expectPolicy(path, "'none'");
    }
  );

  test('allows explicitly configured app documents under the installation subpath', async () => {
    await configure({ APP_EMBED_ALLOWED_ORIGINS: embedOrigins, SUB_PATH: '/tools/' });
    const ancestors = 'https://portal.example.com https://partner.example.com:8443';
    await expectPolicy('/tools/applications/public-app', ancestors);
    await expectPolicy('/tools/applications/public-app/details', ancestors);
    await expectPolicy('/tools/embed-apps/app-id?appSlug=public-app', ancestors);
    await expectPolicy('/tools/applications/old%20app/page%20one', 'https://portal.example.com');
  });

  test('keeps other apps and non-embed routes protected when an app is allowed', async () => {
    await configure({ APP_EMBED_ALLOWED_ORIGINS: embedOrigins, SUB_PATH: '/tools' });
    for (const path of [
      '/applications/public-app',
      '/tools/dashboard',
      '/tools/applications/another-app',
      '/tools/applications/invalid-app',
      '/tools/applications/public-app/LOGIN',
      '/tools/applications/public-app/%6Cogin',
      '/tools/applications/public-app/signup',
      '/tools/applications/public-app/forgot-password',
      '/tools/applications/public-app/reset-password/token',
      '/tools/applications/public-app?version=unreleased',
      '/tools/applications/public-app?env=development',
      '/tools/applications/public-app/versions/version/environments/production',
      '/tools/embed-apps/app-id?appSlug=another-app',
      '/tools/embed-apps/app-id?appSlug=public-app&appSlug=another-app',
    ]) {
      await expectPolicy(path, "'none'");
    }
  });

  test.each([
    { APP_EMBED_ALLOWED_ORIGINS: embedOrigins, DISABLE_APP_EMBED: 'true' },
    { APP_EMBED_ALLOWED_ORIGINS: '{ invalid JSON' },
  ])('blocks embedding when disabled or misconfigured (%j)', async (settings) => {
    await configure(settings);
    await expectPolicy('/applications/public-app', "'none'");
    await expectPolicy('/embed-apps/app-id?appSlug=public-app', "'none'");
  });
});

test.each([
  ['shell.html', "frame-ancestors 'self' https://portal.example.com", true],
  ['templates/example.html', "frame-ancestors 'self'", false],
])('keeps the shipped component asset frame policy for %s', async (asset, ancestors, sandboxed) => {
  const module = await Test.createTestingModule({}).compile();
  const app = module.createNestApplication<NestExpressApplication>();
  const componentAssets = join('assets', 'custom-components');
  app.use((_req, res) => {
    res.setHeader('Content-Security-Policy', "script-src 'self';frame-ancestors 'none'");
    setComponentAssetFrameHeaders(res, join(componentAssets, asset), componentAssets, ['https://portal.example.com']);
    res.type('html').send('<title>Component asset</title>');
  });
  try {
    await app.init();
    const { headers } = await supertest(app.getHttpServer()).get('/').expect(200);
    const directives = headers['content-security-policy'].split(';');
    expect(directives).toContain(ancestors);
    expect(directives.includes('sandbox allow-scripts')).toBe(sandboxed);
    expect(headers['x-frame-options']).toBe('SAMEORIGIN');
  } finally {
    await app.close();
  }
});
