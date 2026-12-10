'use strict';

jest.mock('got', () => ({ __esModule: true, default: jest.fn().mockResolvedValue({ body: 'syntax = "proto3";' }) }));

const got = require('got').default;
const { loadProtoFromRemoteUrl } = require('../lib/operations');

describe('grpcv2 | loading a proto file from a URL', () => {
  const originalEdition = process.env.TOOLJET_EDITION;

  beforeEach(() => {
    got.mockClear();
    process.env.TOOLJET_EDITION = 'ce';
  });

  afterAll(() => {
    if (originalEdition === undefined) delete process.env.TOOLJET_EDITION;
    else process.env.TOOLJET_EDITION = originalEdition;
  });

  it('fetches the file with redirect and connect-time checks attached', async () => {
    await loadProtoFromRemoteUrl('http://93.184.215.14/service.proto');

    expect(got).toHaveBeenCalledWith(
      'http://93.184.215.14/service.proto',
      expect.objectContaining({
        lookup: expect.any(Function),
        hooks: expect.objectContaining({ beforeRedirect: expect.any(Array) }),
      })
    );
  });

  it('says a redirect was blocked, not that the server answered 302', async () => {
    const blocked = Object.assign(new Error('Redirect to http://169.254.169.254/ was blocked.'), {
      code: 'SSRF_BLOCKED',
      response: { statusCode: 302, statusMessage: 'Found' },
    });
    got.mockRejectedValueOnce(blocked);

    await expect(loadProtoFromRemoteUrl('http://93.184.215.14/service.proto')).rejects.toThrow('was blocked');
  });

  it('refuses a blocked address, and fetches nothing', async () => {
    await expect(loadProtoFromRemoteUrl('http://169.254.169.254/service.proto')).rejects.toThrow();
    expect(got).not.toHaveBeenCalled();
  });
});
