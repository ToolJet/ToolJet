import * as dns from 'dns/promises';
import * as net from 'net';
import { assertHostAllowed, hostsToCheck } from '../../../../src/modules/ssrf/outbound-hosts';
import { SSRF_RUNTIME_CONFIG_KEY } from '../../../../src/helpers/ssrf-protection.helper';

/** @group platform */
describe('hostsToCheck', () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>)[SSRF_RUNTIME_CONFIG_KEY];
  });

  const marketplace = 'a-marketplace-plugin-id';

  it.each([
    ['a URL option', 'restapi', null, { url: 'https://api.example.com' }, ['https://api.example.com']],
    ['the host', 'postgresql', null, { host: 'db.example.com', port: 5432 }, ['db.example.com']],
    ['nothing, without options that hold a host', 'runjs', null, { code: 'return 1' }, []],
    [
      'a value once',
      'restapi',
      null,
      { url: 'https://a.example.com', base_url: ' https://a.example.com ' },
      ['https://a.example.com'],
    ],
    [
      'the host in connection string mode, with the hosts of the string',
      'postgresql',
      null,
      { connection_type: 'string', host: '10.0.0.5', connection_string: 'postgres://u:p@db.example.com/app' },
      ['10.0.0.5', 'db.example.com'],
    ],
    [
      'every host of a connection string',
      'mongodb',
      null,
      { connection_type: 'string', connection_string: 'mongodb://u:p@a.example.com:27017,b.example.com:27017/app' },
      ['a.example.com:27017', 'b.example.com:27017'],
    ],
    [
      'no host for a +srv connection string',
      'mongodb',
      null,
      { connection_type: 'string', connection_string: 'mongodb+srv://u:p@cluster0.example.net/app' },
      [],
    ],
    [
      'no host for the +srv format in manual mode',
      'mongodb',
      null,
      { connection_type: 'manual', connection_format: 'mongodb+srv', host: 'cluster0.example.net' },
      [],
    ],
    [
      'not a connection string left behind in manual mode',
      'postgresql',
      null,
      { connection_type: 'manual', host: 'db.example.com', connection_string: 'postgres://old.example.com/app' },
      ['db.example.com'],
    ],
    [
      'only the SSH host behind a tunnel',
      'postgresql',
      null,
      { host: '127.0.0.1', ssh_enabled: 'enabled', ssh_host: 'bastion.example.com' },
      ['bastion.example.com'],
    ],
    [
      'the host when the tunnel is off',
      'mysql',
      null,
      { host: 'db.example.com', ssh_enabled: 'disabled', ssh_host: 'bastion.example.com' },
      ['db.example.com'],
    ],
    [
      'the host of a kind without a tunnel, whatever ssh_enabled says',
      'redis',
      null,
      { host: '10.0.0.5', ssh_enabled: 'enabled', ssh_host: 'bastion.example.com' },
      ['10.0.0.5'],
    ],
    [
      'the host of a marketplace plugin with a tunnel kind',
      'postgresql',
      marketplace,
      { host: '10.0.0.5', ssh_enabled: 'enabled', ssh_host: 'bastion.example.com' },
      ['10.0.0.5'],
    ],
    [
      'not an S3 endpoint that is switched off',
      's3',
      null,
      { endpoint: 'http://minio:9000', endpoint_enabled: false },
      [],
    ],
    [
      'an S3 endpoint that is switched on',
      's3',
      null,
      { endpoint: 'http://minio:9000', endpoint_enabled: true },
      ['http://minio:9000'],
    ],
    [
      'the endpoint of another kind, whatever endpoint_enabled says',
      'engagespot',
      marketplace,
      { endpoint: 'http://10.0.0.5', endpoint_enabled: false },
      ['http://10.0.0.5'],
    ],
  ])('returns %s', (_name, kind, pluginId, options, hosts) => {
    expect(hostsToCheck({ kind, pluginId }, options)).toEqual(hosts);
  });

  it('returns the per-query host only when dynamic connection parameters are on', () => {
    const source = { kind: 'postgresql' };
    expect(hostsToCheck(source, { host: 'db.example.com' }, '10.0.0.5')).toEqual(['db.example.com']);
    expect(
      hostsToCheck(source, { host: 'db.example.com', allow_dynamic_connection_parameters: true }, '10.0.0.5')
    ).toEqual(['db.example.com', '10.0.0.5']);
  });

  describe('with the EE runtime config', () => {
    beforeEach(() => {
      (globalThis as Record<string, unknown>)[SSRF_RUNTIME_CONFIG_KEY] = {
        enabled: true,
        allowedHostnames: new Set<string>(),
        allowedRanges: new net.BlockList(),
      };
    });

    const options = {
      host: '10.0.0.5',
      ssh_enabled: 'enabled',
      ssh_host: '10.0.0.6',
      connection_string: 'postgres://10.0.0.7/app',
      url: 'https://api.example.com',
    };

    it('returns only URL options for a built-in database kind', () => {
      expect(hostsToCheck({ kind: 'postgresql' }, options)).toEqual(['https://api.example.com']);
    });

    it('returns the hosts of a marketplace plugin with a database kind', () => {
      expect(hostsToCheck({ kind: 'postgresql', pluginId: marketplace }, options)).toEqual([
        'https://api.example.com',
        '10.0.0.5',
        '10.0.0.7',
      ]);
    });
  });
});

/** @group platform */
describe('assertHostAllowed', () => {
  const originalEnv = { ...process.env };
  const addresses: Record<string, string> = {
    'db.example.com': '93.184.215.14',
    'internal.example.com': '127.0.0.1',
    h1: '93.184.215.14',
    h2: '127.0.0.1',
  };

  beforeEach(() => {
    jest.spyOn(dns, 'lookup').mockImplementation((async (hostname: string) => {
      if (!addresses[hostname]) throw new Error(`getaddrinfo ENOTFOUND ${hostname}`);
      return [{ address: addresses[hostname], family: 4 }];
    }) as never);
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  describe.each(['ce', 'cloud'])('on %s', (edition) => {
    beforeEach(() => {
      process.env.TOOLJET_EDITION = edition;
    });

    it.each([
      ['a blocked address', '127.0.0.1'],
      ['a blocked address with a port', '169.254.169.254:5432'],
      ['a URL to a blocked address', 'http://169.254.169.254/latest'],
      ['a gRPC address that is blocked', 'grpc://169.254.169.254:50051'],
      ['a name that resolves to a blocked address', 'internal.example.com'],
      ['a list of hosts when one of them is blocked', 'h1:27017,h2'],
      ['a URL with a scheme that is not for the web', 'file:///etc/passwd'],
      ['a Unix socket URL', 'http://unix:/var/run/docker.sock:/containers/json'],
    ])('refuses %s', async (_name, value) => {
      await expect(assertHostAllowed(value)).rejects.toThrow();
    });

    it.each([
      ['a public address', '93.184.215.14'],
      ['a public IPv6 address', '2606:4700:4700::1111'],
      ['a name that resolves to a public address', 'db.example.com:5432'],
      ['a URL to a public name', 'https://db.example.com/v1'],
      ['a list of public hosts', 'h1:27017,db.example.com'],
      ['a name it cannot resolve, which the guard decides', 'only-the-proxy-knows.example.com'],
      ['a socket path', '/var/run/postgresql'],
      ['a value it cannot read as a host', 'not a host!'],
    ])('lets through %s', async (_name, value) => {
      await expect(assertHostAllowed(value)).resolves.toBeUndefined();
    });
  });

  it('lets everything through when the protection is switched off', async () => {
    process.env.TOOLJET_EDITION = 'ce';
    process.env.SSRF_PROTECTION_ENABLED = 'false';
    await expect(assertHostAllowed('http://169.254.169.254/latest')).resolves.toBeUndefined();
  });
});
