/** @group marketplace */
import * as net from 'net';
import { encode } from 'js-base64';
import { PluginsServiceSelector } from '../../../../src/modules/data-sources/services/plugin-selector.service';

const WEB_GLOBALS = ['DOMException', 'MessageChannel', 'MessagePort'];

// Mirrors undici 7, which references these globals at module load.
const pluginCode = `
  const globalsAtLoad = { ${WEB_GLOBALS.map((name) => `${name}: typeof ${name}`).join(', ')} };
  module.exports.default = class { globals() { return globalsAtLoad; } };
`;

function selectorWith(code: string): PluginsServiceSelector {
  const pluginsRepository = {
    findById: jest.fn().mockResolvedValue({ indexFile: { data: Buffer.from(encode(code)) } }),
  };
  // The selector is a singleton that keeps its first repository, so each test starts a new one.
  (PluginsServiceSelector as unknown as { instance?: PluginsServiceSelector }).instance = undefined;
  return new PluginsServiceSelector(pluginsRepository as any, {} as any);
}

describe('PluginsServiceSelector | marketplace plugin sandbox', () => {
  it('should load a plugin that uses non-enumerable web globals at module load', async () => {
    const service = await selectorWith(pluginCode).getService('plugin-id', 'qdrant');

    expect(service.globals()).toEqual(Object.fromEntries(WEB_GLOBALS.map((name) => [name, 'function'])));
  });
});

// A marketplace plugin that opens a socket and says how it ended.
const dialingPluginCode = `
  const net = require('net');
  module.exports.default = class {
    run(sourceOptions, port) {
      return new Promise((resolve) => {
        const socket = net.connect(port, '127.0.0.1');
        socket.once('connect', () => { socket.destroy(); resolve('connected'); });
        socket.once('error', (error) => resolve(error.code));
      });
    }
  };
`;

describe('PluginsServiceSelector | every plugin from getService() is guarded', () => {
  const originalEdition = process.env.TOOLJET_EDITION;
  let listener: net.Server;
  let port: number;
  let connections: number;

  beforeAll(async () => {
    listener = net.createServer((socket) => {
      connections += 1;
      socket.destroy();
    });
    await new Promise<void>((resolve) => listener.listen(0, '127.0.0.1', resolve));
    port = (listener.address() as net.AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise((resolve) => listener.close(resolve));
  });

  beforeEach(() => {
    connections = 0;
    process.env.TOOLJET_EDITION = 'cloud';
  });

  afterEach(() => {
    if (originalEdition === undefined) delete process.env.TOOLJET_EDITION;
    else process.env.TOOLJET_EDITION = originalEdition;
  });

  it('should refuse the connection of a marketplace plugin to a private address', async () => {
    const service = await selectorWith(dialingPluginCode).getService('dialing-plugin-id', 'anything');

    expect({ outcome: await service.run({}, port), connections }).toEqual({ outcome: 'SSRF_BLOCKED', connections: 0 });
  });

  it('should refuse the connection of a built-in plugin to a private address', async () => {
    const service = await selectorWith('').getService(null, 'postgresql');
    const options = {
      host: '127.0.0.1',
      port,
      database: 'app',
      username: 'user',
      password: 'pass',
      ssl_enabled: false,
    };

    await expect(service.testConnection(options)).rejects.toMatchObject({
      description: expect.stringContaining('Requests to 127.0.0.1 are blocked'),
    });
    expect(connections).toBe(0);
  });

  it('should leave a plugin unguarded only when the server manages its address', async () => {
    const service = await selectorWith(dialingPluginCode).getService('dialing-plugin-id', 'anything', true);

    expect(await service.run({}, port)).toBe('connected');
  });
});
