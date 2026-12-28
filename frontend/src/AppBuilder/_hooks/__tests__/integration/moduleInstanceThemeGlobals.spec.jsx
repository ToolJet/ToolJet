/**
 * TH-22: {{globals.theme}} is undefined inside a module placed in an app.
 *
 * A placed module's useAppData resets its store slices during its first render (useModuleStoreInit) and sets
 * globals.theme in a mount effect (setThemeGlobals). The mount effect writes the store, so the subscribed module
 * re-renders at once; the reset used to run on every render until `mounted` flipped, so it ran again after the theme
 * was set and wiped it. Real store, real useModuleStoreInit, initModules and setThemeGlobals.
 */
import React, { useEffect } from 'react';
import { render, act } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import { useModuleStoreInit } from '@/AppBuilder/_hooks/useAppData';

const MODULE_ID = 'module-instance-1';
const pair = (hex) => ({ light: hex, dark: hex });
const THEME = { version: 2, colors: { brand: { primary: pair('#4368E3') } } };

// What useAppData does for a placed module (moduleMode = true), in the same order.
function PlacedModule({ moduleId }) {
  useModuleStoreInit(true, moduleId);
  // Components of the module read their globals through the store.
  useStore((state) => state.resolvedStore.modules[moduleId]?.exposedValues?.globals?.theme);
  // Same as the theme effect in useAppData (setThemeGlobals for this moduleId).
  useEffect(() => {
    useStore.getState().setThemeGlobals(THEME, 'light', 'Harbor', moduleId);
  }, [moduleId]);
  return null;
}

const moduleGlobals = () => useStore.getState().resolvedStore.modules[MODULE_ID]?.exposedValues?.globals;

describe('a placed module keeps the globals its mount effects set', () => {
  test('globals.theme set while the module mounts is still there after mounting', async () => {
    await act(async () => {
      render(<PlacedModule moduleId={MODULE_ID} />);
    });

    expect(moduleGlobals()?.theme).toMatchObject({ mode: 'light', themeName: 'Harbor' });
  });

  test('the module store is reset once, before the mount effects, not again after them', async () => {
    const id = `${MODULE_ID}-order`;
    const steps = [];
    const unsubscribe = useStore.subscribe((state, prev) => {
      const now = state.resolvedStore.modules[id]?.exposedValues?.globals;
      const before = prev.resolvedStore.modules[id]?.exposedValues?.globals;
      if (now !== before) steps.push(now?.theme ? 'theme set' : 'reset');
    });

    await act(async () => {
      render(<PlacedModule moduleId={id} />);
    });
    unsubscribe();

    expect(steps).toEqual(['reset', 'theme set']);
  });
});
