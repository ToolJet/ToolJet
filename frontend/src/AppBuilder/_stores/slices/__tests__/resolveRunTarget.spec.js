// The store loads first, as in the app: importing the slice on its own hits an import cycle.
import '@/AppBuilder/_stores/store';
import { resolveRunTarget } from '@/AppBuilder/_stores/slices/queryPanelSlice';

const stateWith = ({ canvasApp = {}, moduleApp, ...rest } = {}) => ({
  appStore: {
    modules: {
      canvas: { app: canvasApp },
      ...(moduleApp ? { m1: { app: moduleApp } } : {}),
    },
  },
  isPublicAccess: false,
  currentVersionId: 'v1',
  selectedEnvironment: { id: 'selected' },
  ...rest,
});

describe('resolveRunTarget', () => {
  it('targets the current version and the selected environment in the editor', () => {
    expect(resolveRunTarget(stateWith(), 'canvas')).toEqual({ versionId: 'v1', environmentId: 'selected' });
  });

  it('sends no environment for released and public apps', () => {
    expect(resolveRunTarget(stateWith({ canvasApp: { isReleasedApp: true } }), 'canvas').environmentId).toBeUndefined();
    expect(resolveRunTarget(stateWith({ isPublicAccess: true }), 'canvas').environmentId).toBeUndefined();
  });

  it('uses the module version and prefers the live environment over the module one', () => {
    const moduleApp = { currentVersionId: 'mv1', currentAppEnvironmentId: 'frozen', environmentId: 'url' };

    expect(resolveRunTarget(stateWith({ moduleApp }), 'm1')).toEqual({ versionId: 'mv1', environmentId: 'selected' });
    expect(resolveRunTarget(stateWith({ moduleApp, selectedEnvironment: null }), 'm1').environmentId).toBe('frozen');
    expect(
      resolveRunTarget(stateWith({ moduleApp: { environmentId: 'url' }, selectedEnvironment: null }), 'm1')
        .environmentId
    ).toBe('url');
  });
});
