/** @group marketplace */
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
  return new PluginsServiceSelector(pluginsRepository as any, {} as any);
}

describe('PluginsServiceSelector | marketplace plugin sandbox', () => {
  it('should load a plugin that uses non-enumerable web globals at module load', async () => {
    const service = await selectorWith(pluginCode).getService('plugin-id', 'qdrant');

    expect(service.globals()).toEqual(Object.fromEntries(WEB_GLOBALS.map((name) => [name, 'function'])));
  });
});

describe('PluginsServiceSelector | marketplace plugin updates', () => {
  const codeReturning = (label: string) => `module.exports.default = class { which() { return '${label}'; } };`;

  beforeEach(() => {
    // The selector is a process-wide singleton; each case starts with a fresh one.
    (PluginsServiceSelector as unknown as { instance?: PluginsServiceSelector }).instance = undefined;
  });

  it('should run the updated bundle once the installed plugin changes, without a restart', async () => {
    let installed = { updatedAt: new Date('2026-01-01T00:00:00Z'), code: codeReturning('v1.0.0') };
    const findById = jest.fn(async (_id: string, relations?: string[]) => ({
      updatedAt: installed.updatedAt,
      ...(relations?.includes('indexFile') ? { indexFile: { data: Buffer.from(encode(installed.code)) } } : {}),
    }));
    const selector = new PluginsServiceSelector({ findById } as any, {} as any);

    expect((await selector.getService('prometheus-install', 'prometheus')).which()).toBe('v1.0.0');
    expect((await selector.getService('prometheus-install', 'prometheus')).which()).toBe('v1.0.0');

    // Marketplace → Update (or reload) stores the new bundle, which moves updated_at.
    installed = { updatedAt: new Date('2026-12-16T00:00:00Z'), code: codeReturning('v1.0.1') };

    expect((await selector.getService('prometheus-install', 'prometheus')).which()).toBe('v1.0.1');
    // The bundle is read again only when the plugin changed; otherwise it comes from the cache.
    expect(findById.mock.calls.filter(([, relations]) => relations?.includes('indexFile'))).toHaveLength(2);
  });
});
