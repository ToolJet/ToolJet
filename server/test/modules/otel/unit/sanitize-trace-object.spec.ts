import { sanitizeOAuthUrl, sanitizeTraceObject } from '@otel/sanitize';

// Data source credentials arrive as a list of { key, value, encrypted } items.
const dataSourceBody = {
  name: 'orders-db',
  kind: 'postgresql',
  options: [
    { key: 'host', value: 'db.example.com', encrypted: false },
    { key: 'password', value: 'synthetic-db-password', encrypted: true },
    { key: 'connection_string', value: 'postgres://user:synthetic-embedded-secret@db/orders', encrypted: true },
  ],
};

describe('sanitizeTraceObject with data source options', () => {
  it('hides the value of an item marked encrypted', () => {
    const result = sanitizeTraceObject(dataSourceBody);
    expect(JSON.stringify(result)).not.toContain('synthetic-db-password');
    expect(JSON.stringify(result)).not.toContain('synthetic-embedded-secret');
  });

  it('hides the value when the item key names a credential, even if not flagged encrypted', () => {
    const result = sanitizeTraceObject({
      options: [{ key: 'client_secret', value: 'synthetic-client-secret', encrypted: false }],
    });
    expect(JSON.stringify(result)).not.toContain('synthetic-client-secret');
  });

  it('keeps non-secret fields so the span stays useful', () => {
    const result = sanitizeTraceObject(dataSourceBody);
    expect(result).toMatchObject({
      name: 'orders-db',
      kind: 'postgresql',
      options: expect.arrayContaining([{ key: 'host', value: 'db.example.com', encrypted: false }]),
    });
  });

  it('does not change the input object', () => {
    const copy = JSON.parse(JSON.stringify(dataSourceBody));
    sanitizeTraceObject(dataSourceBody);
    expect(dataSourceBody).toEqual(copy);
  });
});

describe('sanitizeTraceObject key names', () => {
  it.each([
    'x-client-secret',
    'x-api-key',
    'privateKey',
    'accessToken',
    'refresh-token',
    'codeVerifier',
    'currentPassword',
    'smtpPass',
    'pwd',
    'xTooljetDelegation',
    'invitationToken',
    'mfa_otp',
    'secretAccessKey',
    'x-amz-signature',
    'connection_string',
  ])('hides %s however it is spelled', (key) => {
    expect(sanitizeTraceObject({ [key]: 'synthetic' })).toEqual({ [key]: '[REDACTED]' });
  });

  it.each([
    'statusCode',
    'errorCode',
    'countryCode',
    'primary_key',
    'helperTextKey',
    'passenger',
    'certain',
    'stateId',
  ])('keeps %s', (key) => {
    expect(sanitizeTraceObject({ [key]: 'plain' })).toEqual({ [key]: 'plain' });
  });

  it('hides header values sent as name and value pairs', () => {
    expect(
      sanitizeTraceObject({
        headers: [
          ['Authorization', 'Bearer synthetic'],
          ['Accept', 'text/html'],
        ],
      })
    ).toEqual({
      headers: [
        ['Authorization', '[REDACTED]'],
        ['Accept', 'text/html'],
      ],
    });
  });

  it('hides { key, value } items whose key is a longer secret name', () => {
    expect(sanitizeTraceObject([{ key: 'smtpPassword', value: 'synthetic' }])).toEqual([
      { key: 'smtpPassword', value: '[REDACTED]' },
    ]);
  });
});

describe('URLs written to request logs', () => {
  it.each([
    ['/reset-password/synthetic', '/reset-password/[REDACTED]'],
    ['/api/workflow-approvals/synthetic/resolve?x=1', '/api/workflow-approvals/[REDACTED]/resolve?x=1'],
    ['/api/join?invitationToken=synthetic', '/api/join'],
    ['/api/apps?page=2', '/api/apps?page=2'],
  ])('%s', (url, expected) => expect(sanitizeOAuthUrl(url)).toBe(expected));
});
