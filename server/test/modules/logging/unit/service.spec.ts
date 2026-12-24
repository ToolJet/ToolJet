import { Test, TestingModule } from '@nestjs/testing';
import { TransactionLogger } from '../../../../src/modules/logging/service';
import { __resetBaseLoggerForTests } from '../../../../src/modules/logging/base-logger';

// Level/OTEL-gating tests live in base-logger.spec.ts — this covers TransactionLogger's
// own job: route/transactionId enrichment and redaction.
describe('TransactionLogger', () => {
  let logger: TransactionLogger;

  beforeEach(async () => {
    __resetBaseLoggerForTests();
    process.env.NODE_ENV = 'test';

    const module: TestingModule = await Test.createTestingModule({
      providers: [TransactionLogger],
    }).compile();

    logger = module.get<TransactionLogger>(TransactionLogger);
  });

  describe('M4 — object params are redacted before they reach the message string', () => {
    it('does not let a plaintext credential leave enrichLogData()', () => {
      // the exact repro shape from the review: a caller passes an options object
      // containing a real credential alongside harmless fields
      const enrichLogData = (logger as unknown as { enrichLogData: (...args: unknown[]) => { msg?: string } })
        .enrichLogData;
      const { msg } = enrichLogData.call(logger, 'datasource connect failed', {
        host: 'db.internal',
        password: 'hunter2',
        ssl: false,
      });

      expect(msg).not.toContain('hunter2');
      expect(msg).toContain('[REDACTED]');
      expect(msg).toContain('db.internal'); // non-sensitive fields still make it through
    });
  });

  describe('a sensitive name is redacted however it is spelled', () => {
    const enrich = (param: Record<string, unknown>): string =>
      (logger as unknown as { enrichLogData: (...args: unknown[]) => { msg?: string } }).enrichLogData.call(
        logger,
        'request',
        param
      ).msg ?? '';

    it.each([
      'client_secret',
      'clientSecret',
      'x-client-secret',
      'CLIENT_SECRET',
      'api_key',
      'apiKey',
      'x-api-key',
      'private_key',
      'privateKey',
      'access_token',
      'accessToken',
      'refreshToken',
      'code_verifier',
      'codeVerifier',
      'current_password',
      'currentPassword',
      'x-tooljet-delegation',
      'xTooljetDelegation',
      'tj_oauth_viewer',
      'code',
    ])('redacts %s', (key) => {
      const msg = enrich({ [key]: 'hunter2' });

      expect(msg).not.toContain('hunter2');
      expect(msg).toContain('[REDACTED]');
    });

    // 'code' is matched whole-key only, so ordinary fields that merely contain it still get logged.
    it.each(['statusCode', 'status_code', 'errorCode', 'encoded', 'countryCode'])('keeps %s', (key) => {
      const msg = enrich({ [key]: 'hunter2' });

      expect(msg).toContain('hunter2');
      expect(msg).not.toContain('[REDACTED]');
    });
  });
});
