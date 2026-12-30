'use strict';

jest.mock('got', () => ({ __esModule: true, default: jest.fn() }));

const got = require('got').default;
const Bigquery = require('../lib').default;

// A Google client error carries `config`/`options` with the service-account key and OAuth tokens,
// so the thrown payload must be built from named fields only.
const buildGoogleError = () => {
  const error = new Error('Table not found: dataset.table');
  error.response = {
    status: { errorResult: { reason: 'notFound' } },
    jobReference: { jobId: 'job_123', location: 'US' },
    configuration: { query: { query: 'SELECT 1' } },
  };
  error.config = { headers: { Authorization: 'Bearer PLANTED_ACCESS_TOKEN' } };
  error.options = { credentials: { private_key: 'PLANTED_PRIVATE_KEY' } };
  return error;
};

// got attaches the request options to the error, and the token request body holds the OAuth secrets.
const buildGotTokenError = () => {
  const error = new Error('Response code 401 (Unauthorized)');
  error.response = { statusCode: 401, body: '{"error":"invalid_grant"}' };
  error.options = {
    json: {
      client_id: 'PLANTED_CLIENT_ID',
      client_secret: 'PLANTED_CLIENT_SECRET',
      refresh_token: 'PLANTED_REFRESH_TOKEN',
    },
  };
  return error;
};

const failingClient = (error) => ({
  getDatasets: () => {
    throw error;
  },
  createQueryJob: () => {
    throw error;
  },
});

const catchError = async (promise) => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected the call to reject');
};

const PLANTED_SECRETS = [
  'PLANTED_ACCESS_TOKEN',
  'PLANTED_PRIVATE_KEY',
  'PLANTED_CLIENT_ID',
  'PLANTED_CLIENT_SECRET',
  'PLANTED_REFRESH_TOKEN',
];

const expectNoPlantedSecrets = (payload) => {
  const serialized = JSON.stringify(payload);
  PLANTED_SECRETS.forEach((secret) => expect(serialized).not.toContain(secret));
};

describe('bigquery', () => {
  beforeEach(() => {
    got.mockReset();
  });

  describe('executeOperation error payload', () => {
    it('should carry the named job fields and nothing else', async () => {
      const service = new Bigquery();

      const thrown = await catchError(
        service['executeOperation'](
          failingClient(buildGoogleError()),
          { authentication_type: 'service_account' },
          { operation: 'list_datasets' }
        )
      );

      expect(thrown.name).toBe('QueryError');
      // toEqual, not toMatchObject: an extra `error` key must fail this test.
      expect(thrown.data).toEqual({
        reason: 'notFound',
        message: 'Table not found: dataset.table',
        jobId: 'job_123',
        location: 'US',
        query: 'SELECT 1',
      });
      expectNoPlantedSecrets(thrown.data);
    });

    it('should not leak credentials on the OAuth unauthorized path', async () => {
      const service = new Bigquery();
      const error = buildGoogleError();
      error.response.statusCode = 401;

      const thrown = await catchError(
        service['executeOperation'](failingClient(error), { authentication_type: 'oauth2' }, { operation: 'list_datasets' })
      );

      expect(thrown.name).toBe('OAuthUnauthorizedClientError');
      expect(Object.keys(thrown.data).sort()).toEqual(
        ['jobId', 'location', 'message', 'query', 'reason', 'statusCode'].sort()
      );
      expectNoPlantedSecrets(thrown.data);
    });
  });

  describe('executeSqlMode error payload', () => {
    it('should not leak credentials on the OAuth unauthorized path', async () => {
      const service = new Bigquery();
      const error = buildGoogleError();
      error.response.statusCode = 401;

      const thrown = await catchError(
        service['executeSqlMode'](failingClient(error), { authentication_type: 'oauth2' }, { query: 'SELECT 1' })
      );

      expect(thrown.name).toBe('OAuthUnauthorizedClientError');
      expect(Object.keys(thrown.data).sort()).toEqual(
        ['jobId', 'location', 'message', 'query', 'reason', 'statusCode'].sort()
      );
      expectNoPlantedSecrets(thrown.data);
    });
  });

  describe('refreshToken error payload', () => {
    it('should not leak the token request body on the unauthorized path', async () => {
      const service = new Bigquery();
      got.mockRejectedValue(buildGotTokenError());

      const thrown = await catchError(
        service.refreshToken(
          { refresh_token: 'PLANTED_REFRESH_TOKEN', client_id: 'PLANTED_CLIENT_ID', client_secret: 'PLANTED_CLIENT_SECRET' },
          'data-source-id',
          'user-id',
          false
        )
      );

      expect(thrown.name).toBe('OAuthUnauthorizedClientError');
      expect(typeof thrown.description).toBe('string');
      expect(Object.keys(thrown.data).sort()).toEqual(['message', 'reason', 'responseBody', 'statusCode'].sort());
      expectNoPlantedSecrets(thrown.data);
      expectNoPlantedSecrets(thrown.description);
    });
  });
});
