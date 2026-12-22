/**
 * CORS: with ENABLE_CORS=true any origin may call the API, but only trusted origins get credentials.
 *
 * @group platform
 */
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import * as supertest from 'supertest';
import { setSecurityHeaders } from '@helpers/bootstrap.helper';

jest.mock('@helpers/utils.helper', () => ({}));

const HOST = 'https://tooljet.synthetic.example';
const CUSTOM_DOMAIN = 'apps.synthetic.example';
const FOREIGN = 'https://other.synthetic.example';

describe('CORS credentials', () => {
  let app;

  const start = async (enableCors: boolean) => {
    const module = await Test.createTestingModule({
      providers: [{ provide: DataSource, useValue: { query: async () => [{ domain: CUSTOM_DOMAIN }] } }],
    }).compile();
    app = module.createNestApplication();
    const settings = { TOOLJET_HOST: HOST, ENABLE_CORS: enableCors ? 'true' : 'false', SUB_PATH: '' };
    setSecurityHeaders(app, new ConfigService(settings), { log: jest.fn(), warn: jest.fn(), error: jest.fn() });
    await app.init();
  };
  const preflight = (origin: string) =>
    supertest(app.getHttpServer())
      .options('/api/anything')
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'GET');

  afterEach(async () => {
    await app?.close();
  });

  describe('with ENABLE_CORS=true', () => {
    beforeEach(() => start(true));

    it('should answer a foreign origin without credentials', async () => {
      const res = await preflight(FOREIGN);
      expect(res.headers['access-control-allow-origin']).toBe(FOREIGN);
      expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    });

    it('should keep credentials for the ToolJet host', async () => {
      const res = await preflight(HOST);
      expect(res.headers['access-control-allow-origin']).toBe(HOST);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    it('should keep credentials for an active custom domain', async () => {
      const res = await preflight(`https://${CUSTOM_DOMAIN}`);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });
  });

  describe('without ENABLE_CORS', () => {
    beforeEach(() => start(false));

    it('should refuse a foreign origin', async () => {
      const res = await preflight(FOREIGN);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('should keep credentials for the ToolJet host', async () => {
      const res = await preflight(HOST);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    });
  });
});
