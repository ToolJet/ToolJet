'use strict';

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

const failingClient = (error) => ({
  getDatasets: () => {
    throw error;
  },
});

describe('bigquery', () => {
  describe('executeOperation error payload', () => {
    it('should keep the named job fields and drop the client error', async () => {
      const service = new Bigquery();

      await expect(
        service['executeOperation'](
          failingClient(buildGoogleError()),
          { authentication_type: 'service_account' },
          { operation: 'list_datasets' }
        )
      ).rejects.toMatchObject({
        name: 'QueryError',
        data: {
          reason: 'notFound',
          jobId: 'job_123',
          location: 'US',
          query: 'SELECT 1',
          message: 'Table not found: dataset.table',
        },
      });
    });

    it('should not leak credentials from the client error', async () => {
      const service = new Bigquery();
      let thrown;

      try {
        await service['executeOperation'](
          failingClient(buildGoogleError()),
          { authentication_type: 'service_account' },
          { operation: 'list_datasets' }
        );
      } catch (error) {
        thrown = error;
      }

      expect(Object.keys(thrown.data)).toEqual(
        expect.not.arrayContaining(['error', 'options', 'config', 'headers'])
      );
      expect(JSON.stringify(thrown.data)).not.toContain('PLANTED_ACCESS_TOKEN');
      expect(JSON.stringify(thrown.data)).not.toContain('PLANTED_PRIVATE_KEY');
    });

    it('should not leak credentials on the OAuth unauthorized path', async () => {
      const service = new Bigquery();
      const error = buildGoogleError();
      error.response.statusCode = 401;
      let thrown;

      try {
        await service['executeOperation'](
          failingClient(error),
          { authentication_type: 'oauth2' },
          { operation: 'list_datasets' }
        );
      } catch (caught) {
        thrown = caught;
      }

      expect(thrown.name).toBe('OAuthUnauthorizedClientError');
      expect(Object.keys(thrown.data)).toEqual(
        expect.not.arrayContaining(['error', 'options', 'config', 'headers', 'response'])
      );
      expect(JSON.stringify(thrown.data)).not.toContain('PLANTED_ACCESS_TOKEN');
      expect(JSON.stringify(thrown.data)).not.toContain('PLANTED_PRIVATE_KEY');
    });
  });
});
