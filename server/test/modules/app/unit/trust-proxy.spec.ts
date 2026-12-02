/** @group platform */
import { readFileSync } from 'fs';
import { join } from 'path';
import * as express from 'express';
import * as request from 'supertest';
import { applyTrustProxy, parseTrustProxy } from '@helpers/trust-proxy.helper';

describe('TOOLJET_TRUST_PROXY | Express trust proxy setting', () => {
  describe('parseTrustProxy', () => {
    it('should read the forms Express accepts', () => {
      const parsed = Object.fromEntries(
        ['true', 'FALSE', '1', '2', 'loopback', ' 10.0.0.0/8 , 192.168.1.1 ,', 'loopback,linklocal'].map((v) => [
          v,
          parseTrustProxy(v),
        ])
      );

      expect(parsed).toEqual({
        true: true,
        FALSE: false,
        '1': 1,
        '2': 2,
        loopback: ['loopback'],
        ' 10.0.0.0/8 , 192.168.1.1 ,': ['10.0.0.0/8', '192.168.1.1'],
        'loopback,linklocal': ['loopback', 'linklocal'],
      });
    });

    it('should treat unset or blank as no setting', () => {
      expect([parseTrustProxy(undefined), parseTrustProxy(''), parseTrustProxy('   ')]).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
    });
  });

  describe('applyTrustProxy', () => {
    it('should not touch the app when the variable is unset', () => {
      const app = { set: jest.fn() };

      expect(applyTrustProxy(app, undefined)).toBeUndefined();
      expect(app.set).not.toHaveBeenCalled();
    });

    it('should set trust proxy when the variable is set', () => {
      const app = { set: jest.fn() };

      applyTrustProxy(app, '1');

      expect(app.set).toHaveBeenCalledWith('trust proxy', 1);
    });

    it('should make req.ip the forwarded client only when set', async () => {
      const ipOf = async (value: string | undefined) => {
        const app = express();
        applyTrustProxy(app, value);
        app.get('/ip', (req, res) => res.send(req.ip));
        return (await request(app).get('/ip').set('X-Forwarded-For', '203.0.113.9')).text;
      };

      const [unset, oneHop] = [await ipOf(undefined), await ipOf('1')];

      expect(unset).not.toBe('203.0.113.9');
      expect(oneHop).toBe('203.0.113.9');
    });

    it('should stop on an address Express cannot parse', () => {
      expect(() => applyTrustProxy(express(), '10.0.0.0/99')).toThrow();
    });

    it('should be applied to the app at boot', () => {
      const main = readFileSync(join(__dirname, '../../../../src/main.ts'), 'utf8');

      expect(main).toMatch(/^\s*const trustProxy = applyTrustProxy\(app\);$/m);
    });
  });
});
