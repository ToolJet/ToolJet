/** @group platform */
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DataSource } from 'typeorm';
import * as cookieParser from 'cookie-parser';
import * as supertest from 'supertest';
import { setSecurityHeaders, setupCsrfOriginCheck } from '@helpers/bootstrap.helper';
import { resetCustomDomainOriginsCache } from '@helpers/custom-domain-origins.helper';

jest.mock('@helpers/utils.helper', () => ({}));

const HOST = 'https://tooljet.synthetic.example';
const FOREIGN = 'https://evil.synthetic.example';
const DOMAIN_A = 'https://apps.a.synthetic.example';
const WS_A = '11111111-1111-4111-8111-111111111111';
const WS_B = '22222222-2222-4222-8222-222222222222';
const SESSION_COOKIE = 'tj_auth_token=signed-session';

const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };

/** Answers the two lookups the middleware makes: live custom domains, and what /api/session's query names. */
const WORKSPACES: Record<string, string> = {
  'workspace-a': WS_A,
  'workspace-b': WS_B,
  'app-in-a': WS_A,
  'app-in-b': WS_B,
};
async function fakeQuery(sql: string, params: string[] = []) {
  if (sql.includes('FROM custom_domains')) return [{ domain: 'apps.a.synthetic.example', organization_id: WS_A }];
  return params.filter((name) => WORKSPACES[name]).map((name) => ({ organization_id: WORKSPACES[name] }));
}

/** A bare app with the real CSRF check and CORS setup in front of a 204 handler. */
async function buildApp(settings: Record<string, string>): Promise<INestApplication> {
  const module = await Test.createTestingModule({
    providers: [{ provide: DataSource, useValue: { query: fakeQuery } }],
  }).compile();
  const app = module.createNestApplication<NestExpressApplication>();
  // Pin every flag: ConfigService falls back to process.env, and .env.test may set ENABLE_CORS.
  const config = new ConfigService({
    TOOLJET_HOST: HOST,
    SUB_PATH: '',
    ENABLE_CORS: 'false',
    ENABLE_PRIVATE_APP_EMBED: 'false',
    ENABLE_CUSTOM_DOMAINS: 'false',
    ...settings,
  });
  app.use(cookieParser());
  setupCsrfOriginCheck(app, config);
  setSecurityHeaders(app, config, logger);
  app.use((_req, res) => res.status(204).end());
  await app.init();
  return app;
}

describe('Cross-origin requests through the bootstrap middleware', () => {
  let app: INestApplication;
  const http = () => supertest(app.getHttpServer());

  beforeEach(() => resetCustomDomainOriginsCache());
  afterEach(async () => {
    await app?.close();
  });

  describe('CORS | who may read responses with the user cookie', () => {
    it('should give TOOLJET_HOST credentialed CORS', async () => {
      app = await buildApp({});
      const response = await http()
        .options('/api/session')
        .set('Origin', HOST)
        .set('Access-Control-Request-Method', 'GET');

      expect(response.headers).toMatchObject({
        'access-control-allow-origin': HOST,
        'access-control-allow-credentials': 'true',
      });
    });

    it('should give a live custom domain credentialed CORS', async () => {
      app = await buildApp({ ENABLE_CUSTOM_DOMAINS: 'true' });
      const response = await http()
        .options('/api/session')
        .set('Origin', DOMAIN_A)
        .set('Access-Control-Request-Method', 'GET');

      expect(response.headers).toMatchObject({
        'access-control-allow-origin': DOMAIN_A,
        'access-control-allow-credentials': 'true',
      });
    });

    it('should refuse a foreign origin by default', async () => {
      app = await buildApp({});
      const response = await http()
        .options('/api/session')
        .set('Origin', FOREIGN)
        .set('Access-Control-Request-Method', 'GET');

      expect(response.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('should answer a foreign origin without credentials when ENABLE_CORS is on', async () => {
      app = await buildApp({ ENABLE_CORS: 'true', ENABLE_PRIVATE_APP_EMBED: 'true' });
      const response = await http()
        .options('/api/session')
        .set('Origin', FOREIGN)
        .set('Access-Control-Request-Method', 'GET');

      expect(response.headers['access-control-allow-origin']).toBe(FOREIGN);
      expect(response.headers['access-control-allow-credentials']).toBeUndefined();
    });
  });

  describe.each([
    ['ENABLE_CORS', { ENABLE_CORS: 'true' }],
    ['ENABLE_PRIVATE_APP_EMBED', { ENABLE_PRIVATE_APP_EMBED: 'true' }],
  ])('CSRF | mutations under %s', (_, settings) => {
    beforeEach(async () => {
      app = await buildApp(settings);
    });

    it('should refuse a foreign mutation that carries the session cookie', async () => {
      await http().post('/api/organizations').set('Origin', FOREIGN).set('Cookie', SESSION_COOKIE).expect(403);
    });

    it('should refuse a cookie mutation from a browser that stripped the Origin', async () => {
      await http()
        .post('/api/organizations')
        .set('Sec-Fetch-Site', 'cross-site')
        .set('Cookie', SESSION_COOKIE)
        .expect(403);
    });

    it('should allow a foreign mutation without the session cookie (token clients)', async () => {
      await http().post('/api/organizations').set('Origin', FOREIGN).expect(204);
    });

    it('should allow mutations from TOOLJET_HOST, as in an embedded app frame', async () => {
      await http().post('/api/organizations').set('Origin', HOST).set('Cookie', SESSION_COOKIE).expect(204);
    });

    it('should leave reads to CORS', async () => {
      await http().get('/api/session').set('Origin', FOREIGN).set('Cookie', SESSION_COOKIE).expect(204);
    });
  });

  describe('CSRF | without cross-site cookie settings', () => {
    it('should not check origins (cookies stay SameSite=Strict)', async () => {
      app = await buildApp({});
      await http().post('/api/organizations').set('Origin', FOREIGN).set('Cookie', SESSION_COOKIE).expect(204);
    });
  });

  describe('custom domains | a domain is trusted only for its own workspace', () => {
    beforeEach(async () => {
      app = await buildApp({ ENABLE_CUSTOM_DOMAINS: 'true' });
    });

    it('should allow a request for the domain workspace', async () => {
      await http().post('/api/data-queries').set('Origin', DOMAIN_A).set('tj-workspace-id', WS_A).expect(204);
    });

    it('should allow a request that names no workspace', async () => {
      await http().get('/api/session').set('Origin', DOMAIN_A).expect(204);
    });

    it('should refuse a read for another workspace', async () => {
      await http().get('/api/apps').set('Origin', DOMAIN_A).set('tj-workspace-id', WS_B).expect(403);
    });

    it('should refuse a mutation for another workspace', async () => {
      await http().post('/api/data-queries').set('Origin', DOMAIN_A).set('tj-workspace-id', WS_B).expect(403);
    });

    it('should refuse a switch to another workspace', async () => {
      await http().get(`/api/switch/${WS_B}`).set('Origin', DOMAIN_A).expect(403);
    });

    it.each([
      ['workspaceSlug', 'workspace-b'],
      ['appId', 'app-in-b'],
    ])('should refuse a session read that names another workspace through %s', async (param, value) => {
      await http()
        .get('/api/session')
        .query({ [param]: value })
        .set('Origin', DOMAIN_A)
        .expect(403);
    });

    it.each([
      ['workspaceSlug', 'workspace-a'],
      ['appId', 'app-in-a'],
    ])('should allow a session read that names the domain workspace through %s', async (param, value) => {
      await http()
        .get('/api/session')
        .query({ [param]: value })
        .set('Origin', DOMAIN_A)
        .expect(204);
    });

    it('should let TOOLJET_HOST act for any workspace', async () => {
      await http().get('/api/apps').set('Origin', HOST).set('tj-workspace-id', WS_B).expect(204);
    });

    it('should refuse a foreign mutation even without a cookie, as before', async () => {
      await http().post('/api/data-queries').set('Origin', FOREIGN).expect(403);
    });

    it('should keep the binding with ENABLE_CORS on', async () => {
      await app.close();
      app = await buildApp({ ENABLE_CUSTOM_DOMAINS: 'true', ENABLE_CORS: 'true' });
      await http().get('/api/apps').set('Origin', DOMAIN_A).set('tj-workspace-id', WS_B).expect(403);
    });
  });
});
