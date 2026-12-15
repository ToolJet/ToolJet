/** @group platform */
import { instanceToPlain } from 'class-transformer';
import {
  MASKED_OPTION_VALUE,
  toDataSourceOptionValuesV2,
  toDataSourceV2Response,
  toTestDataSourceConnectionV2Response,
} from '@modules/data-sources/dto/v2';
import { redactConnectionTestMessage } from '@modules/data-sources/service';

describe('Data Sources v2 responses', () => {
  describe('options', () => {
    it('should mask every encrypted value and keep plain ones', () => {
      expect(
        toDataSourceOptionValuesV2({
          host: { value: 'db.internal', encrypted: false },
          password: { credential_id: 'cred-1', encrypted: true },
          port: { value: 5432 },
        })
      ).toEqual([
        { key: 'host', value: 'db.internal', encrypted: false },
        { key: 'password', value: MASKED_OPTION_VALUE, encrypted: true },
        { key: 'port', value: 5432, encrypted: false },
      ]);
    });

    it('should drop OAuth token keys', () => {
      const keys = toDataSourceOptionValuesV2({
        client_id: { value: 'abc' },
        access_token: { value: 'at' },
        refresh_token: { value: 'rt' },
        tokenData: { value: { access_token: 'at' } },
        token_data: { value: 'td' },
      }).map((option) => option.key);

      expect(keys).toEqual(['client_id']);
    });

    it('should read options stored as a JSON string and treat missing ones as empty', () => {
      expect(toDataSourceOptionValuesV2('{"host":{"value":"h"}}')).toEqual([
        { key: 'host', value: 'h', encrypted: false },
      ]);
      expect(toDataSourceOptionValuesV2(null)).toEqual([]);
    });

    it('should never serialise a credential id or the stored secret', () => {
      const response = toDataSourceV2Response({ id: 'ds-1', name: 'Orders', kind: 'postgresql', correlationId: null }, [
        { environmentId: 'env-1', options: { password: { credential_id: 'cred-1', value: 'leak', encrypted: true } } },
      ]);

      const body = JSON.stringify(instanceToPlain(response));
      expect(body).not.toContain('cred-1');
      expect(body).not.toContain('leak');
    });
  });

  it('should fall back to the id as the correlation id and use snake_case keys', () => {
    const response = toDataSourceV2Response({ id: 'ds-1', name: 'Orders', kind: 'postgresql', correlationId: null }, [
      { environmentId: 'env-1', options: {} },
    ]);

    expect(instanceToPlain(response)).toEqual({
      id: 'ds-1',
      name: 'Orders',
      kind: 'postgresql',
      correlation_id: 'ds-1',
      options: [{ environment_id: 'env-1', values: [] }],
    });
  });

  it('should return a message only for a failed connection test', () => {
    expect(instanceToPlain(toTestDataSourceConnectionV2Response('ok', 'ignored'))).toEqual({ status: 'ok' });
    expect(instanceToPlain(toTestDataSourceConnectionV2Response('failed', 'boom'))).toEqual({
      status: 'failed',
      message: 'boom',
    });
  });

  describe('connection test message', () => {
    const stored = {
      host: { value: 'db.internal', encrypted: false },
      password: { credential_id: 'cred-1', encrypted: true },
      user: { value: '{{constants.db_user}}', encrypted: false },
    };
    const resolved = { host: 'db.internal', password: 'hunter2-secret', user: 'svc-orders', access_token: 'tok-12345' };

    it('should redact decrypted secrets, resolved constants and tokens but keep plain values', () => {
      const message = 'login svc-orders@db.internal with hunter2-secret failed, token tok-12345';

      expect(redactConnectionTestMessage(message, stored, resolved)).toBe(
        'login ********@db.internal with ******** failed, token ********'
      );
    });

    it('should leave values shorter than four characters alone', () => {
      expect(redactConnectionTestMessage('bad pin abc', { pin: { encrypted: true } }, { pin: 'abc' })).toBe(
        'bad pin abc'
      );
    });

    it('should cap the message at 500 characters', () => {
      const redacted = redactConnectionTestMessage('x'.repeat(600), {}, {});

      expect(redacted).toBe(`${'x'.repeat(500)}…`);
    });
  });
});
