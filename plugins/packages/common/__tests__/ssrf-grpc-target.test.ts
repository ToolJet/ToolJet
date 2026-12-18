/**
 * gRPC resolves a target's host name itself when it connects. resolveSSRFSafeGrpcTarget checks the name, then
 * pins the channel to the address its checked lookup returned, so DNS that answers differently at connect time
 * (rebinding) cannot reach an internal host. TLS and :authority keep the configured name.
 */
import * as dnsPromises from 'dns/promises';
import * as dns from 'dns';

jest.mock('dns/promises', () => ({ ...jest.requireActual('dns/promises'), resolve4: jest.fn(), resolve6: jest.fn() }));
jest.mock('dns', () => ({ ...jest.requireActual('dns'), lookup: jest.fn() }));

import { resolveSSRFSafeGrpcTarget } from '../lib/ssrf-protection';

const PUBLIC = '93.184.216.34';
const METADATA = '169.254.169.254';

const answerAtCheck = (address: string) => {
  (dnsPromises.resolve4 as unknown as jest.Mock).mockResolvedValue([address]);
  (dnsPromises.resolve6 as unknown as jest.Mock).mockRejectedValue(
    Object.assign(new Error('ENODATA'), { code: 'ENODATA' })
  );
};
const answerAtConnect = (address: string) =>
  (dns.lookup as unknown as jest.Mock).mockImplementation((_host, _options, callback) => callback(null, address, 4));

describe('resolveSSRFSafeGrpcTarget', () => {
  beforeEach(() => {
    process.env.SSRF_PROTECTION_ENABLED = 'true';
    delete process.env.TOOLJET_EDITION;
  });
  afterEach(() => {
    delete process.env.SSRF_PROTECTION_ENABLED;
    jest.resetAllMocks();
  });

  it('dials the address that was checked and keeps the host name for TLS and :authority', async () => {
    answerAtCheck(PUBLIC);
    answerAtConnect(PUBLIC);

    await expect(resolveSSRFSafeGrpcTarget('grpc.example.test:443', true)).resolves.toEqual({
      address: `${PUBLIC}:443`,
      channelOptions: {
        'grpc.default_authority': 'grpc.example.test:443',
        'grpc.ssl_target_name_override': 'grpc.example.test',
      },
    });
  });

  it('refuses a name that passes the check but resolves to the metadata address when dialled (DNS rebinding)', async () => {
    answerAtCheck(PUBLIC);
    answerAtConnect(METADATA);

    await expect(resolveSSRFSafeGrpcTarget('grpc.example.test:50051', false)).rejects.toMatchObject({
      message: expect.stringMatching(/blocked/),
    });
  });

  it('dials an IP literal as given, after the check', async () => {
    await expect(resolveSSRFSafeGrpcTarget(`${PUBLIC}:50051`, false)).resolves.toEqual({
      address: `${PUBLIC}:50051`,
      channelOptions: {},
    });
    await expect(resolveSSRFSafeGrpcTarget(`${METADATA}:50051`, false)).rejects.toThrow(/blocked/);
    expect(dns.lookup).not.toHaveBeenCalled();
  });

  it('dials the target unchanged when the policy is off', async () => {
    process.env.SSRF_PROTECTION_ENABLED = 'false';

    await expect(resolveSSRFSafeGrpcTarget('grpc.example.test:50051', false)).resolves.toEqual({
      address: 'grpc.example.test:50051',
      channelOptions: {},
    });
    expect(dns.lookup).not.toHaveBeenCalled();
  });
});

describe('resolveSSRFSafeGrpcTarget | target shapes', () => {
  beforeEach(() => (process.env.SSRF_PROTECTION_ENABLED = 'true'));
  afterEach(() => {
    delete process.env.SSRF_PROTECTION_ENABLED;
    jest.resetAllMocks();
  });

  it("uses grpc-js's default port 443 when the target has none", async () => {
    answerAtCheck(PUBLIC);
    answerAtConnect(PUBLIC);

    await expect(resolveSSRFSafeGrpcTarget('grpc.example.test', false)).resolves.toMatchObject({
      address: `${PUBLIC}:443`,
    });
  });

  it.each(['unix:/var/run/app.sock', 'grpc.example.test:50051/path', 'user@grpc.example.test:50051'])(
    'refuses %s, which is not host:port',
    async (target) => {
      answerAtCheck(PUBLIC);
      answerAtConnect(PUBLIC);

      await expect(resolveSSRFSafeGrpcTarget(target, false)).rejects.toThrow(/Invalid gRPC server address|blocked/);
    }
  );
});
