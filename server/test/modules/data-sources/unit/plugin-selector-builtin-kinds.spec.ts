/** @group platform */
import { PluginsServiceSelector } from '../../../../src/modules/data-sources/services/plugin-selector.service';

describe('PluginsServiceSelector | built-in kinds', () => {
  const tooljetDb = { name: 'tooljetdb service' };
  const tooljetStorage = { name: 'tooljetstorage service' };
  let selector: PluginsServiceSelector;

  beforeEach(() => {
    // The selector keeps its first instance; start each test from a fresh one.
    (PluginsServiceSelector as unknown as { instance?: PluginsServiceSelector }).instance = undefined;
    selector = new PluginsServiceSelector({} as never, tooljetDb as never, tooljetStorage as never);
  });

  it('should route tooljetstorage and tooljetdb to their own services, even with a plugin id', async () => {
    const routed = {
      tooljetdb: await selector.getService(undefined, 'tooljetdb'),
      tooljetstorage: await selector.getService(undefined, 'tooljetstorage'),
      storageWithPluginId: await selector.getService('plugin-id', 'tooljetstorage'),
    };

    expect(routed).toEqual({
      tooljetdb: tooljetDb,
      tooljetstorage: tooljetStorage,
      storageWithPluginId: tooljetStorage,
    });
  });
});
