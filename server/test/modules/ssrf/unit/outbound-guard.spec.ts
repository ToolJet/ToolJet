import * as http from 'http';
import * as net from 'net';
import got from 'got';
import { Logger } from '@nestjs/common';
import { ProxyAgent, request } from 'undici';
import { guardPlugin, separateFetchPools } from '../../../../src/modules/ssrf/outbound-guard';
import { SSRF_RUNTIME_CONFIG_KEY } from '../../../../src/helpers/ssrf-protection.helper';

type Outcome = 'connected' | string;

// Opens a real socket and says how it ended: 'connected', or the error code.
const dial = (...target: [number, string] | [net.TcpSocketConnectOpts]): Promise<Outcome> =>
  new Promise((resolve) => {
    const socket = (net.connect as (...args: unknown[]) => net.Socket)(...target);
    socket.once('connect', () => {
      socket.destroy();
      resolve('connected');
    });
    socket.once('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message));
  });

const httpGet = (url: string): Promise<Outcome> =>
  new Promise((resolve) => {
    http
      .get(url, { agent: false }, (response) => {
        response.resume();
        resolve('connected');
      })
      .once('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message));
  });

// Through the default agent, which keeps idle sockets and hands them to the next request for the same host and port.
const httpGetPooled = (url: string): Promise<Outcome> =>
  new Promise((resolve) => {
    http
      .get(url, (response) => {
        response.resume();
        response.once('end', () => resolve('connected'));
      })
      .once('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? error.message));
  });

const fetchUrl = (url: string): Promise<Outcome> =>
  fetch(url).then(
    () => 'connected',
    (error: { cause?: NodeJS.ErrnoException }) => error.cause?.code ?? 'failed'
  );

// Says only whether the guard refused: what the network answers for these addresses differs by machine.
const dialMetadata = (address = '169.254.169.254'): Promise<Outcome> =>
  new Promise((resolve) => {
    const socket = net.connect(80, address);
    const answer = (code?: string) => {
      socket.destroy();
      resolve(code === 'SSRF_BLOCKED' ? 'SSRF_BLOCKED' : 'not blocked');
    };
    socket.once('error', (error: NodeJS.ErrnoException) => answer(error.code));
    socket.once('connect', () => answer());
    setTimeout(answer, 500);
  });

// A stand-in plugin: each method opens a connection the way a real plugin's client library would.
const plugin = {
  run: (_sourceOptions: Record<string, unknown>, port: number, host = '127.0.0.1') => dial(port, host),
  runWithOptions: (_sourceOptions: Record<string, unknown>, port: number, host: string) => dial({ port, host }),
  runHttp: (_sourceOptions: Record<string, unknown>, url: string) => httpGet(url),
  runFetch: (_sourceOptions: Record<string, unknown>, url: string) => fetchUrl(url),
  runHttpPooled: (_sourceOptions: Record<string, unknown>, url: string) => httpGetPooled(url),
  runLater: (_sourceOptions: Record<string, unknown>, port: number) =>
    new Promise<Outcome>((resolve) => setTimeout(() => dial(port, '127.0.0.1').then(resolve), 5)),
  runThroughTunnel: async (_sourceOptions: Record<string, unknown>) => {
    const tunnel = net.createServer((socket) => socket.end());
    await new Promise<void>((resolve) => tunnel.listen(0, '127.0.0.1', resolve));
    const outcome = await dial((tunnel.address() as net.AddressInfo).port, '127.0.0.1');
    await new Promise((resolve) => tunnel.close(resolve));
    return outcome;
  },
  runMetadata: (_sourceOptions: Record<string, unknown>, address?: string) => dialMetadata(address),
  // `invokeMethod` takes the source options as its third argument.
  invokeMethod: (_methodName: string, _context: unknown, _sourceOptions: Record<string, unknown>) => dialMetadata(),
  kind: 'restapi',
};

/** @group platform */
describe('outbound guard', () => {
  const originalEnv = { ...process.env };
  let server: http.Server;
  let port: number;

  beforeAll(async () => {
    server = http.createServer((_request, response) => response.end('ok'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as net.AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    delete (globalThis as Record<string, unknown>)[SSRF_RUNTIME_CONFIG_KEY];
  });

  const guarded = (kind = 'restapi', pluginId: string | null = null) => guardPlugin(plugin, { kind, pluginId });
  const allow = (...addresses: string[]) => {
    const allowedRanges = new net.BlockList();
    addresses.filter((address) => net.isIP(address)).forEach((address) => allowedRanges.addAddress(address));
    (globalThis as Record<string, unknown>)[SSRF_RUNTIME_CONFIG_KEY] = {
      enabled: true,
      allowedHostnames: new Set(addresses.filter((address) => !net.isIP(address))),
      allowedRanges,
    };
  };

  describe('on Cloud', () => {
    beforeEach(() => {
      process.env.TOOLJET_EDITION = 'cloud';
    });

    it('leaves connections of the server itself alone', async () => {
      expect(await dial(port, '127.0.0.1')).toBe('connected');
      expect(await plugin.run({}, port)).toBe('connected');
    });

    it('refuses a private address, however the plugin opens the connection', async () => {
      expect({
        portAndHost: await guarded().run({}, port),
        options: await guarded().runWithOptions({}, port, '127.0.0.1'),
        http: await guarded().runHttp({}, `http://127.0.0.1:${port}/`),
        fetch: await guarded().runFetch({}, `http://127.0.0.1:${port}/`),
        afterATimer: await guarded().runLater({}, port),
      }).toEqual({
        portAndHost: 'SSRF_BLOCKED',
        options: 'SSRF_BLOCKED',
        http: 'SSRF_BLOCKED',
        fetch: 'SSRF_BLOCKED',
        afterATimer: 'SSRF_BLOCKED',
      });
    });

    it('refuses a name that resolves to a private address', async () => {
      expect({
        socket: await guarded().runWithOptions({}, port, 'localhost'),
        http: await guarded().runHttp({}, `http://localhost:${port}/`),
        fetch: await guarded().runFetch({}, `http://localhost:${port}/`),
      }).toEqual({ socket: 'SSRF_BLOCKED', http: 'SSRF_BLOCKED', fetch: 'SSRF_BLOCKED' });
    });

    it('says which address was refused', async () => {
      const refused = new Promise<Error>((resolve) => {
        guardPlugin({ run: () => net.connect(port, '127.0.0.1').once('error', resolve) }, { kind: 'restapi' }).run();
      });
      expect((await refused).message).toBe(
        'Requests to 127.0.0.1 are blocked because it is a private network address.'
      );
    });

    it('rejects the request of a client that follows a redirect to a private address, and does not end the process', async () => {
      const redirector = http.createServer((_request, response) => {
        response.writeHead(302, { Location: 'http://169.254.169.254/latest/meta-data/' }).end();
      });
      await new Promise<void>((resolve) => redirector.listen(0, '127.0.0.1', resolve));
      const redirectUrl = `http://127.0.0.1:${(redirector.address() as net.AddressInfo).port}/`;
      const uncaught = jest.fn();
      process.on('uncaughtException', uncaught);

      // The redirector is on the allowlist; the address it redirects to is not.
      allow('127.0.0.1');
      const outcome = await guardPlugin(
        {
          run: () =>
            got(redirectUrl, { retry: 0 }).then(
              () => 'connected',
              (error: { code?: string }) => error.code
            ),
        },
        { kind: 'prometheus', pluginId: 'a-marketplace-plugin-id' }
      ).run();
      await new Promise((resolve) => setImmediate(resolve));

      process.off('uncaughtException', uncaught);
      await new Promise((resolve) => redirector.close(resolve));
      expect({ outcome, uncaught: uncaught.mock.calls.length }).toEqual({ outcome: 'SSRF_BLOCKED', uncaught: 0 });
    });

    describe('idle connections', () => {
      it('are not handed to a plugin when the server opened them', async () => {
        const url = `http://127.0.0.1:${port}/`;
        expect({ http: await httpGetPooled(url), fetch: await fetchUrl(url) }).toEqual({
          http: 'connected',
          fetch: 'connected',
        });
        expect({
          http: await guarded().runHttpPooled({}, url),
          fetch: await guarded().runFetch({}, url),
        }).toEqual({ http: 'SSRF_BLOCKED', fetch: 'SSRF_BLOCKED' });
      });

      it('are not handed to a plugin when a plugin with other rights opened them', async () => {
        const url = `http://127.0.0.1:${port}/`;
        allow(); // built-in database kinds are not checked under the EE runtime config
        expect({
          http: await guarded('postgresql').runHttpPooled({}, url),
          fetch: await guarded('postgresql').runFetch({}, url),
        }).toEqual({ http: 'connected', fetch: 'connected' });
        expect({
          http: await guarded('restapi').runHttpPooled({}, url),
          fetch: await guarded('restapi').runFetch({}, url),
        }).toEqual({ http: 'SSRF_BLOCKED', fetch: 'SSRF_BLOCKED' });
      });

      it('are still reused by the same plugin', async () => {
        const url = `http://127.0.0.1:${port}/`;
        allow('127.0.0.1');
        const opened = () => new Promise<number>((resolve) => server.getConnections((_error, count) => resolve(count)));
        await guarded().runHttpPooled({}, url);
        const before = await opened();
        await guarded().runHttpPooled({}, url);
        expect(await opened()).toBe(before);
      });
    });

    it('checks database kinds too', async () => {
      expect(await guarded('postgresql').run({}, port)).toBe('SSRF_BLOCKED');
    });

    it('lets a plugin reach a local port that it opened itself, the local end of an SSH tunnel', async () => {
      expect(await guarded('postgresql').runThroughTunnel({})).toBe('connected');
    });

    it('lets requests go to the proxy of the server', async () => {
      process.env.GLOBAL_AGENT_HTTP_PROXY = `http://127.0.0.1:${port}`;
      expect(await guarded().run({}, port)).toBe('connected');
    });

    describe('the AWS addresses that hold the role of the server', () => {
      const role = { instance_metadata_credentials: 'aws_instance_credentials' };
      const keys = { instance_metadata_credentials: 'iam_access_keys' };

      it('are open to a built-in AWS kind only when the data source is set to use the role', async () => {
        expect({
          role: await guarded('s3').runMetadata(role),
          roleByArn: await guarded('dynamodb').runMetadata({ instance_metadata_credentials: 'aws_arn_role' }),
          keys: await guarded('s3').runMetadata(keys),
          otherKind: await guarded('graphql').runMetadata(role),
        }).toEqual({ role: 'not blocked', roleByArn: 'not blocked', keys: 'SSRF_BLOCKED', otherKind: 'SSRF_BLOCKED' });
      });

      it('are open to REST API only with the AWS credential provider chain', async () => {
        expect({
          chain: await guarded('restapi').runMetadata({ use_credential_provider_chain: true }),
          keys: await guarded('restapi').runMetadata({ use_credential_provider_chain: false }),
        }).toEqual({ chain: 'not blocked', keys: 'SSRF_BLOCKED' });
      });

      it('are open in a plugin method, which takes the source options as its third argument', async () => {
        expect({
          role: await guarded('dynamodb').invokeMethod('listTables', {}, role),
          keys: await guarded('dynamodb').invokeMethod('listTables', {}, keys),
        }).toEqual({ role: 'not blocked', keys: 'SSRF_BLOCKED' });
      });

      it('are never open to a marketplace plugin, whatever kind it gives', async () => {
        expect(await guarded('s3', 'a-marketplace-plugin-id').runMetadata(role)).toBe('SSRF_BLOCKED');
      });

      it.each(['169.254.169.254', '169.254.170.2', '169.254.170.23', 'fd00:ec2::254', 'fd00:ec2::23'])(
        'include %s, and no other link-local address',
        async (address) => {
          expect(await guarded('s3').runMetadata(role, address)).toBe('not blocked');
          expect(await guarded('s3').runMetadata(role, '169.254.1.1')).toBe('SSRF_BLOCKED');
        }
      );
    });

    it('does not guard a property that is not a method', () => {
      expect(guarded().kind).toBe('restapi');
    });
  });

  describe('the fetch dispatcher', () => {
    const DISPATCHER = Symbol.for('undici.globalDispatcher.1');
    type Holder = { [DISPATCHER]?: InstanceType<typeof ProxyAgent> };

    it('gives plugin code a plain client when the server uses one that cannot be copied', async () => {
      // A proxy client cannot be built without its URL. Nothing listens on this one.
      const holder: Holder = { [DISPATCHER]: new ProxyAgent('http://127.0.0.1:9') };
      separateFetchPools(holder as never);
      allow('127.0.0.1');
      const url = `http://127.0.0.1:${port}/`;
      const status = () =>
        request(url, { dispatcher: holder[DISPATCHER] }).then(
          (response) => response.statusCode,
          () => 'failed'
        );

      expect({
        server: await status(),
        plugin: await guardPlugin({ run: status }, { kind: 'restapi' }).run(),
      }).toEqual({ server: 'failed', plugin: 200 });
    });

    it('warns when this Node version keeps the dispatcher somewhere else', () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      separateFetchPools({} as never);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Could not find the fetch dispatcher'));
      warn.mockRestore();
    });
  });

  describe('on CE', () => {
    beforeEach(() => {
      process.env.TOOLJET_EDITION = 'ce';
    });

    it('refuses a loopback address but allows localhost by name, as the URL check does', async () => {
      expect({
        address: await guarded().run({}, port),
        name: await guarded().runWithOptions({}, port, 'localhost'),
      }).toEqual({ address: 'SSRF_BLOCKED', name: 'connected' });
    });

    it('does nothing when the protection is switched off', async () => {
      process.env.SSRF_PROTECTION_ENABLED = 'false';
      expect(await guarded().run({}, port)).toBe('connected');
    });
  });

  describe('with the EE runtime config', () => {
    it('refuses a private address until it is on the allowlist, by address or by name', async () => {
      allow();
      expect(await guarded().run({}, port)).toBe('SSRF_BLOCKED');
      allow('127.0.0.1');
      expect(await guarded().run({}, port)).toBe('connected');
      allow('localhost');
      expect(await guarded().runWithOptions({}, port, 'localhost')).toBe('connected');
    });

    it('leaves built-in database kinds unchecked, but not a marketplace plugin with a database kind', async () => {
      allow();
      expect({
        builtIn: await guarded('postgresql').run({}, port),
        marketplace: await guarded('postgresql', 'a-marketplace-plugin-id').run({}, port),
      }).toEqual({ builtIn: 'connected', marketplace: 'SSRF_BLOCKED' });
    });

    it('does nothing when the protection is switched off', async () => {
      allow();
      (globalThis as unknown as Record<string, { enabled: boolean }>)[SSRF_RUNTIME_CONFIG_KEY].enabled = false;
      expect(await guarded().run({}, port)).toBe('connected');
    });
  });
});
