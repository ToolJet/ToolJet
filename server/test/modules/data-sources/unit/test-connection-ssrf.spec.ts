import * as net from 'net';
import * as dns from 'dns/promises';
import { DataSourcesUtilService } from '../../../../src/modules/data-sources/util.service';
import { SSRF_RUNTIME_CONFIG_KEY } from '../../../../src/helpers/ssrf-protection.helper';

type ValidateTestConnectionOptions = {
  validateSourceOptionsForSSRF(
    kind: string,
    pluginId: string | undefined,
    options: Record<string, unknown>,
    queryHost?: unknown
  ): Promise<void>;
};

describe('DataSourcesUtilService.validateSourceOptionsForSSRF', () => {
  const service = Object.create(DataSourcesUtilService.prototype) as unknown as ValidateTestConnectionOptions;
  const validate = (kind: string, options: Record<string, unknown>, pluginId?: string, queryHost?: unknown) =>
    service.validateSourceOptionsForSSRF(kind, pluginId, options, queryHost);

  beforeEach(() => {
    (globalThis as Record<string, unknown>)[SSRF_RUNTIME_CONFIG_KEY] = {
      enabled: true,
      allowedHostnames: new Set<string>(),
      allowedRanges: new net.BlockList(),
    };
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>)[SSRF_RUNTIME_CONFIG_KEY];
    jest.restoreAllMocks();
  });

  describe('database kinds', () => {
    it('skips the host check for a built-in database kind', async () => {
      await expect(validate('postgresql', { host: '127.0.0.1' })).resolves.toBeUndefined();
      await expect(validate('mysql', { host: '127.0.0.1', protocol: 'hostname' })).resolves.toBeUndefined();
    });

    it('skips the host check for Fujitsu Enterprise Postgres, like PostgreSQL', async () => {
      await expect(validate('fujitsupostgres', { host: '127.0.0.1', port: 27500 })).resolves.toBeUndefined();
    });

    it('still checks the host when a marketplace plugin_id comes with a database kind', async () => {
      await expect(validate('mysql', { host: '127.0.0.1' }, 'a-marketplace-plugin-id')).rejects.toThrow();
      await expect(validate('fujitsupostgres', { host: '127.0.0.1' }, 'a-marketplace-plugin-id')).rejects.toThrow();
    });
  });

  describe('database kinds without the EE runtime config', () => {
    const originalEdition = process.env.TOOLJET_EDITION;

    beforeEach(() => {
      delete (globalThis as Record<string, unknown>)[SSRF_RUNTIME_CONFIG_KEY];
    });

    afterEach(() => {
      if (originalEdition === undefined) delete process.env.TOOLJET_EDITION;
      else process.env.TOOLJET_EDITION = originalEdition;
    });

    it('checks the host of a built-in database kind on CE', async () => {
      process.env.TOOLJET_EDITION = 'ce';
      await expect(validate('postgresql', { host: '127.0.0.1', port: 5432 })).rejects.toThrow();
      await expect(validate('fujitsupostgres', { host: '127.0.0.1', port: 27500 })).rejects.toThrow();
    });

    it('checks the host of a built-in database kind on Cloud', async () => {
      process.env.TOOLJET_EDITION = 'cloud';
      await expect(validate('postgresql', { host: '169.254.169.254', port: 5432 })).rejects.toThrow();
      await expect(validate('fujitsupostgres', { host: '169.254.169.254', port: 27500 })).rejects.toThrow();
    });
  });

  describe('hosts outside the host field, on CE', () => {
    const originalEdition = process.env.TOOLJET_EDITION;

    beforeEach(() => {
      delete (globalThis as Record<string, unknown>)[SSRF_RUNTIME_CONFIG_KEY];
      process.env.TOOLJET_EDITION = 'ce';
      jest.spyOn(dns, 'resolve4').mockResolvedValue(['93.184.215.14']);
      jest.spyOn(dns, 'resolve6').mockResolvedValue([]);
    });

    afterEach(() => {
      if (originalEdition === undefined) delete process.env.TOOLJET_EDITION;
      else process.env.TOOLJET_EDITION = originalEdition;
    });

    it('checks the SSH tunnel host only when the tunnel is enabled', async () => {
      const options = { host: 'db.example.com', ssh_host: '169.254.169.254' };
      await expect(validate('postgresql', { ...options, ssh_enabled: 'enabled' })).rejects.toThrow();
      await expect(validate('postgresql', { ...options, ssh_enabled: 'disabled' })).resolves.toBeUndefined();
    });

    it('checks every host of a URL-style connection string', async () => {
      const options = (connection_string: string) => ({ connection_type: 'string', connection_string });
      await expect(validate('postgresql', options('postgres://user:p@ss@169.254.169.254:5432/db'))).rejects.toThrow();
      await expect(validate('mongodb', options('mongodb://db.example.com:27017,127.0.0.1:27017/db'))).rejects.toThrow();
      await expect(validate('postgresql', options('postgres://user:pass@db.example.com/db'))).resolves.toBeUndefined();
    });

    it('checks the server of a key=value connection string', async () => {
      const options = { connection_type: 'string', connection_string: 'Server=tcp:127.0.0.1,1433;Database=app' };
      await expect(validate('mssql', options)).rejects.toThrow();
    });

    it('ignores a host left behind when the data source is in connection string mode', async () => {
      const options = { host: '169.254.169.254', connection_string: 'postgres://user:pass@db.example.com/db' };
      await expect(validate('postgresql', { ...options, connection_type: 'string' })).resolves.toBeUndefined();
      await expect(validate('postgresql', { ...options, connection_type: 'manual' })).rejects.toThrow();
    });

    it('ignores a custom endpoint that is switched off', async () => {
      const options = { endpoint: 'http://169.254.169.254' };
      await expect(validate('s3', { ...options, endpoint_enabled: false })).resolves.toBeUndefined();
      await expect(validate('s3', { ...options, endpoint_enabled: true })).rejects.toThrow();
    });

    it('ignores a connection string left behind when the data source is not in connection string mode', async () => {
      const options = {
        connection_type: 'manual',
        host: 'db.example.com',
        connection_string: 'postgres://127.0.0.1/db',
      };
      await expect(validate('postgresql', options)).resolves.toBeUndefined();
    });

    it('checks a host that carries its own scheme as a URL', async () => {
      await expect(validate('woocommerce', { host: 'http://169.254.169.254' })).rejects.toThrow();
      await expect(validate('woocommerce', { host: 'https://store.example.com' })).resolves.toBeUndefined();
    });

    it('checks the server of a SQL Server string that mixes a URL prefix with key=value pairs', async () => {
      const options = (connection_string: string) => ({ connection_type: 'string', connection_string });
      await expect(validate('mssql', options('sqlserver://127.0.0.1:1433;database=app'))).rejects.toThrow();
      await expect(validate('mssql', options('sqlserver://db.example.com:1433;database=app'))).resolves.toBeUndefined();
    });

    it('checks a gRPC address, which has no scheme or a grpc one, as a host', async () => {
      await expect(validate('grpc', { url: 'grpc.example.com:50051' })).resolves.toBeUndefined();
      await expect(validate('grpcv2', { url: 'grpcs://grpc.example.com:443' })).resolves.toBeUndefined();
      await expect(validate('grpc', { url: '169.254.169.254:50051' })).rejects.toThrow('169.254.169.254');
      await expect(validate('grpcv2', { url: 'grpc://169.254.169.254:50051' })).rejects.toThrow('169.254.169.254');
    });

    it('still refuses a URL option with a scheme that is not for the web', async () => {
      await expect(validate('restapi', { url: 'file:///etc/passwd' })).rejects.toThrow("'file:' is not allowed");
    });

    it('checks the per-query host only when dynamic connection parameters are on', async () => {
      const options = { host: 'db.example.com' };
      await expect(
        validate('postgresql', { ...options, allow_dynamic_connection_parameters: true }, undefined, '169.254.169.254')
      ).rejects.toThrow();
      await expect(validate('postgresql', options, undefined, '169.254.169.254')).resolves.toBeUndefined();
    });
  });

  describe('an IPv6 address as the host, on Cloud', () => {
    const originalEdition = process.env.TOOLJET_EDITION;

    beforeEach(() => {
      delete (globalThis as Record<string, unknown>)[SSRF_RUNTIME_CONFIG_KEY];
      process.env.TOOLJET_EDITION = 'cloud';
    });

    afterEach(() => {
      if (originalEdition === undefined) delete process.env.TOOLJET_EDITION;
      else process.env.TOOLJET_EDITION = originalEdition;
    });

    it('allows a public address and blocks a private one, with or without a port', async () => {
      await expect(validate('postgresql', { host: '2606:4700:4700::1111', port: 5432 })).resolves.toBeUndefined();
      await expect(validate('postgresql', { host: '2606:4700:4700::1111' })).resolves.toBeUndefined();
      await expect(validate('postgresql', { host: '::1', port: 5432 })).rejects.toThrow('private network address');
    });
  });

  describe('hosts outside the host field, with the EE runtime config', () => {
    it('skips them for a built-in database kind, like the host', async () => {
      await expect(
        validate(
          'postgresql',
          {
            host: '127.0.0.1',
            ssh_enabled: 'enabled',
            ssh_host: '127.0.0.1',
            connection_type: 'string',
            connection_string: 'postgres://127.0.0.1/db',
            allow_dynamic_connection_parameters: true,
          },
          undefined,
          '127.0.0.1'
        )
      ).resolves.toBeUndefined();
    });

    it('checks them when a marketplace plugin_id comes with a database kind', async () => {
      await expect(
        validate('postgresql', { ssh_enabled: 'enabled', ssh_host: '127.0.0.1' }, 'a-marketplace-plugin-id')
      ).rejects.toThrow();
    });
  });

  describe('every other kind', () => {
    it('checks host/port/protocol on an HTTP-style kind', async () => {
      await expect(validate('influxdb', { host: '127.0.0.1', port: 8086, protocol: 'http' })).rejects.toThrow();
    });

    it('checks URL-style options on a kind that is not listed anywhere', async () => {
      await expect(validate('s3', { endpoint: 'http://169.254.169.254' })).rejects.toThrow();
      await expect(validate('qdrant', { url: 'http://127.0.0.1:6333' })).rejects.toThrow();
    });

    it.each([
      ['prometheus', 'server_url'],
      ['confluence', 'site_url'],
      ['couchbase', 'data_api_url'],
      ['openrouter', 'baseUrl'],
      ['portkey', 'gatewayUrl'],
      ['servicenow', 'instance_url'],
      ['supabase', 'project_url'],
      ['weaviate', 'instanceUrl'],
    ])('checks the %s option %s', async (kind, key) => {
      await expect(validate(kind, { [key]: 'http://169.254.169.254' }, 'a-marketplace-plugin-id')).rejects.toThrow(
        '169.254.169.254'
      );
    });

    it.each(['mcp_endpoint', 'flow_trigger_path'])(
      'checks the servicenow option %s when it is a full URL and allows it as a path',
      async (key) => {
        jest.spyOn(dns, 'resolve4').mockResolvedValue(['93.184.215.14']);
        jest.spyOn(dns, 'resolve6').mockResolvedValue([]);
        const options = { instance_url: 'https://example.service-now.com' };
        const check = (value: string) =>
          validate('servicenow', { ...options, [key]: value }, 'a-marketplace-plugin-id');
        await expect(check('/sncapps/mcp-server/mcp/custom')).resolves.toBeUndefined();
        await expect(check('api/x_scope/tooljet_flow/run')).resolves.toBeUndefined();
        await expect(check(' http://169.254.169.254/latest')).rejects.toThrow('169.254.169.254');
      }
    );

    it('checks the gRPC proto file URL only when proto files are loaded from a URL', async () => {
      const options = { proto_file_url: 'http://169.254.169.254/service.proto' };
      await expect(validate('grpcv2', { ...options, proto_files: 'import_proto_file' })).rejects.toThrow();
      await expect(validate('grpcv2', { ...options, proto_files: 'server_reflection' })).resolves.toBeUndefined();
    });

    it('treats a non-http protocol value as no scheme and validates the host as https', async () => {
      jest.spyOn(dns, 'resolve4').mockResolvedValue(['93.184.215.14']);
      jest.spyOn(dns, 'resolve6').mockResolvedValue([]);
      await expect(validate('couchdb', { host: 'example.com', protocol: 'hostname' })).resolves.toBeUndefined();
    });
  });
});
