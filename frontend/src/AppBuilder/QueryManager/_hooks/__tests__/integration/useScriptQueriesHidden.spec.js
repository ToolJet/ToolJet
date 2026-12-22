/**
 * The query panel hides RunJS, RunPy and transformations in a React builder app wherever its released view would
 * refuse to run them, and nowhere else.
 */
import { renderHook } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import { useScriptQueriesHidden } from '../../useScriptQueriesHidden';

const openApp = (buildMode, publicConfig = {}) => {
  window.public_config = publicConfig;
  const appStore = useStore.getState().appStore;
  useStore.setState({ appStore: { ...appStore, modules: { ...appStore?.modules, canvas: { app: { buildMode } } } } });
};

const hidden = () => {
  const { result, unmount } = renderHook(() => useScriptQueriesHidden());
  const value = result.current;
  unmount();
  return value;
};

afterEach(() => {
  delete window.public_config;
});

describe('useScriptQueriesHidden', () => {
  test('hides them in a React builder app with isolation on, the default and the only value cloud runs', () => {
    openApp('code', {});
    expect(hidden()).toBe(true);
    openApp('code', { CODE_MODE_ISOLATION: 'on' });
    expect(hidden()).toBe(true);
  });

  test('hides them with isolation on for viewers only: the editor runs them, the released app refuses them', () => {
    openApp('code', { CODE_MODE_ISOLATION: 'viewer' });
    expect(hidden()).toBe(true);
  });

  test('offers them where the released app runs them too', () => {
    openApp('code', { CODE_MODE_ISOLATION: 'off' });
    expect(hidden()).toBe(false);
    openApp('code', { CODE_MODE_STRICT_BINDINGS: 'false' });
    expect(hidden()).toBe(false);
  });

  test('never hides them in a visual app', () => {
    openApp('visual', {});
    expect(hidden()).toBe(false);
    openApp(undefined, {});
    expect(hidden()).toBe(false);
  });
});
