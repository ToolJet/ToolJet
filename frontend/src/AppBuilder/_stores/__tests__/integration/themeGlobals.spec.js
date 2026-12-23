/**
 * {{globals.theme...}}: the app's theme colours, border radii and shadows, read in bindings and offered by
 * autocomplete. useAppData publishes them (setThemeGlobals) whenever the theme or the light / dark mode changes.
 *
 * Real composed store; nothing mocked.
 */
import useStore from '@/AppBuilder/_stores/store';
import { DEFAULT_BORDER_RADII, DEFAULT_SHADOWS } from '@tooljet/widget-definitions';
import { baseTheme } from '@/AppBuilder/_stores/utils';
import { seedApp, componentDefinition, binding } from '@/test/app-builder';

const state = () => useStore.getState();

const theme = (extraRadii = []) => ({
  ...baseTheme.definition,
  colors: { brand: { primary: { light: '#4368E3', dark: '#4A6DD9' } } },
  borderRadius: [...DEFAULT_BORDER_RADII, ...extraRadii],
  shadows: DEFAULT_SHADOWS,
});
const card = { id: 'card', name: 'Card', value: 12 };

const seed = () =>
  seedApp({
    c1: componentDefinition('c1', 'text1', 'Text', {
      text: binding('{{globals.theme.colors.brand.primary.current}} {{globals.theme.borderRadius.large.value}}'),
    }),
  });
const text = () => state().getResolvedComponent('c1').properties.text;

describe('globals.theme', () => {
  test('a binding reads the theme colour for the current mode and a radius, and follows a mode change', async () => {
    seed();
    state().setThemeGlobals(theme(), 'light');
    await Promise.resolve();
    expect(text()).toBe('#4368E3 6');

    state().setThemeGlobals(theme(), 'dark', 'Acme brand');
    await Promise.resolve();
    expect(text()).toBe('#4A6DD9 6');
    // `name` stays the mode for saved apps (documented as {{globals.theme.name == "light" ...}}); `mode` says it plainly.
    expect(state().resolvedStore.modules.canvas.exposedValues.globals.theme).toMatchObject({
      name: 'dark',
      mode: 'dark',
      themeName: 'Acme brand',
    });
  });

  test('a radius the new theme does not have is gone', () => {
    seed();
    state().setThemeGlobals(theme([card]), 'light');
    expect(state().resolvedStore.modules.canvas.exposedValues.globals.theme.borderRadius.card).toEqual({
      name: 'Card',
      value: 12,
    });
    state().setThemeGlobals(theme(), 'light');
    expect(state().resolvedStore.modules.canvas.exposedValues.globals.theme.borderRadius.card).toBeUndefined();
  });

  test('autocomplete offers the theme values down to a colour for the current mode and a shadow CSS', () => {
    seed();
    state().initSuggestions('canvas');
    state().setThemeGlobals(theme([card]), 'light', 'Acme brand');
    const hints = state().suggestions.appHints.map((h) => h.hint);
    expect(hints).toEqual(
      expect.arrayContaining([
        'globals.theme.mode',
        'globals.theme.themeName',
        'globals.theme.colors.brand.primary.current',
        'globals.theme.borderRadius.card.value',
        'globals.theme.shadows.b300.value',
        'globals.theme.shadows.b300.color.dark',
      ])
    );
  });
});
