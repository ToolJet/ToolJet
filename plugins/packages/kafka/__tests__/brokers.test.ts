// plugins/packages/kafka/__tests__/brokers.test.ts
import { assertBrokersAllowed } from '../lib/brokers';

describe('assertBrokersAllowed', () => {
  const env = process.env;
  beforeEach(() => {
    process.env = { ...env, TOOLJET_EDITION: 'cloud' };
  });
  afterEach(() => {
    process.env = env;
  });

  it('rejects a cloud metadata address', async () => {
    await expect(assertBrokersAllowed([{ host: '169.254.169.254', port: 9092 }])).rejects.toThrow();
  });
  it('accepts a public host', async () => {
    await expect(assertBrokersAllowed([{ host: '8.8.8.8', port: 9092 }])).resolves.toBeUndefined();
  });
});
