import * as http from 'http';
import * as net from 'net';
import got from 'got';
import { guardPlugin } from '../../../../src/modules/ssrf/outbound-guard';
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

const fetchUrl = (url: string): Promise<Outcome> =>
  fetch(url).then(
    () => 'connected',
    (error: { cause?: NodeJS.ErrnoException }) => error.cause?.code ?? 'failed'
  );

// A stand-in plugin: each method opens a connection the way a real plugin's client library would.
const plugin = {
  run: (_sourceOptions: Record<string, unknown>, port: number, host = '127.0.0.1') => dial(port, host),
  runWithOptions: (_sourceOptions: Record<string, unknown>, port: number, host: string) => dial({ port, host }),
  runHttp: (_sourceOptions: Record<string, unknown>, url: string) => httpGet(url),
  runFetch: (_sourceOptions: Record<string, unknown>, url: string) => fetchUrl(url),
  runLater: (_sourceOptions: Record<string, unknown>, port: number) =>
    new Promise<Outcome>((resolve) => setTimeout(() => dial(port, '127.0.0.1').then(resolve), 5)),
  runThroughTunnel: async (_sourceOptions: Record<string, unknown>) => {
    const tunnel = net.createServer((socket) => socket.end());
    await new Promise<void>((resolve) => tunnel.listen(0, '127.0.0.1', resolve));
    const outcome = await dial((tunnel.address() as net.AddressInfo).port, '127.0.0.1');
    await new Promise((resolve) => tunnel.close(resolve));
    return outcome;
  },
  // Says only whether the guard refused: what the network answers for this address differs by machine.
  runMetadata: (_sourceOptions: Record<string, unknown>) =>
    new Promise<Outcome>((resolve) => {
      const socket = net.connect(80, '169.254.169.254');
      const answer = (code?: string) => {
        socket.destroy();
        resolve(code === 'SSRF_BLOCKED' ? 'SSRF_BLOCKED' : 'not blocked');
      };
      socket.once('error', (error: NodeJS.ErrnoException) => answer(error.code));
      socket.once('connect', () => answer());
      setTimeout(answer, 500);
    }),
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

    it('lets an AWS kind read the role of the server only when the data source is set to use it', async () => {
      expect({
        role: await guarded('s3').runMetadata({ instance_metadata_credentials: 'aws_instance_credentials' }),
        keys: await guarded('s3').runMetadata({ instance_metadata_credentials: 'iam_access_keys' }),
        otherKind: await guarded().runMetadata({ instance_metadata_credentials: 'aws_instance_credentials' }),
      }).toEqual({ role: 'not blocked', keys: 'SSRF_BLOCKED', otherKind: 'SSRF_BLOCKED' });
    });

    it('does not guard a property that is not a method', () => {
      expect(guarded().kind).toBe('restapi');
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
