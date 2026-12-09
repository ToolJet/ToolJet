import { themeColorTokens, toV2 } from '@tooljet/widget-definitions';
import { onBrandText, primaryStrong } from './onBrandText';

// Theme border radii and box shadows: one variable per item, keyed by its stable id. A widget set to a theme item
// points at it with its own saved value as the fallback (var(--cc-border-radius-<id>, 6px)).
const RADIUS_PREFIX = '--cc-border-radius-';
const SHADOW_PREFIX = '--cc-box-shadow-';
const cssName = (id) => String(id).replace(/[^a-zA-Z0-9_-]/g, '-');
export const radiusVar = (id) => `${RADIUS_PREFIX}${cssName(id)}`;
export const shadowVar = (id) => `${SHADOW_PREFIX}${cssName(id)}`;

/**
 * The CSS variables a theme writes on <html> in the given mode, as `{ name: value }`; `null` means remove it, so a
 * previous theme's value does not linger. Colours come from the theme's v2 `colors` (toV2 builds them from the old
 * groups), under the names saved widgets already use (`--cc-primary-brand`, Strong = `--cc-default-border`).
 * @param {object} definition  a theme definition in either shape
 * @param {'light' | 'dark'} mode
 * @returns {Record<string, string | null>}
 */
export const themeVariables = (definition, mode) => {
  const primary = toV2(definition).colors.brand?.primary?.[mode];
  // On solid: text on solid colour fills. The theme's own value, else the readable label colour for the brand.
  const vars = { '--cc-onSolid-text': onBrandText(primary) };

  themeColorTokens(definition).forEach(({ group, token, cssVar, light, dark }) => {
    vars[cssVar] = `${mode === 'dark' ? dark : light}`;
    if (group === 'text' && token === 'placeholder') {
      vars['--cc-default-icon'] = vars[cssVar];
      vars['--cc-default-icon-light'] = `${light}`;
      vars['--cc-default-icon-dark'] = `${dark}`;
      vars['--cc-placeholder-text-light'] = `${light}`;
      vars['--cc-placeholder-text-dark'] = `${dark}`;
    }
  });

  // Not colours, for the component packs: the radius scale, the label colour and fill on the brand, and the font.
  const radius = definition?.border?.radius;
  ['default', 'small', 'large'].forEach((size) => {
    const value = Number(radius?.[size]);
    vars[`--cc-radius-${size}`] = Number.isFinite(value) ? `${value}px` : null;
  });
  vars['--cc-on-primary-brand'] = onBrandText(primary);
  vars['--cc-primary-brand-strong'] = primaryStrong(primary);
  // The theme's stored font (typography, else the old text.font). Not toV2's default: a theme that stores none (the
  // shipped ones) leaves the component packs on their own font, as before.
  const storedFont = definition?.typography?.fontFamily ?? definition?.text?.font;
  const font = typeof storedFont === 'string' ? storedFont.trim() : '';
  vars['--cc-font-family'] = font ? `'${font.replace(/'/g, '')}', ui-sans-serif, system-ui, sans-serif` : null;

  const { borderRadius, shadows } = toV2(definition);
  borderRadius.forEach(({ id, value }) => (vars[radiusVar(id)] = `${value}px`));
  shadows.forEach(
    ({ id, x, y, blur, spread, color }) =>
      (vars[shadowVar(id)] = `${x}px ${y}px ${blur}px ${spread}px ${color?.[mode]}`)
  );
  return vars;
};

const withCurrent = (pair, mode) => ({ light: pair?.light, dark: pair?.dark, current: pair?.[mode] });

/**
 * What an app reads in {{globals.theme...}}: the mode (`mode`; also `name`, which saved apps read as the mode), the
 * theme's name (`themeName`), every colour as `{ light, dark, current }`, and the border radii
 * (`value` in px, a number) and shadows (their parts, and `value`: the CSS in the current mode) keyed by id. An unset
 * On solid is the colour the app uses for it.
 * @param {object} definition  a theme definition in either shape
 * @param {'light' | 'dark'} mode
 * @param {string} [themeName]
 */
export const themeGlobals = (definition, mode, themeName) => {
  const { colors, borderRadius, shadows } = toV2(definition);
  const shown = { ...colors, text: { ...colors.text } };
  if (!shown.text.onSolid) {
    const primary = colors.brand?.primary;
    shown.text.onSolid = { light: onBrandText(primary?.light), dark: onBrandText(primary?.dark) };
  }
  const colorGlobals = {};
  Object.entries(shown).forEach(([group, tokens]) => {
    colorGlobals[group] = {};
    Object.entries(tokens || {}).forEach(([token, pair]) => (colorGlobals[group][token] = withCurrent(pair, mode)));
  });
  return {
    name: mode,
    mode,
    themeName,
    colors: colorGlobals,
    borderRadius: Object.fromEntries(borderRadius.map(({ id, name, value }) => [id, { name, value }])),
    shadows: Object.fromEntries(
      shadows.map(({ id, name, x, y, blur, spread, color }) => [
        id,
        {
          name,
          x,
          y,
          blur,
          spread,
          color: withCurrent(color, mode),
          value: `${x}px ${y}px ${blur}px ${spread}px ${color?.[mode]}`,
        },
      ])
    ),
  };
};

/**
 * Writes `vars` (themeVariables) on `root`'s inline style: sets each, removes the null ones, and removes border
 * radius and shadow variables a previous theme wrote that this one does not have, so widgets pointing at them fall
 * back to their saved value.
 * @param {HTMLElement} root
 * @param {Record<string, string | null>} vars
 */
export const applyThemeVariables = (root, vars) => {
  const { style } = root;
  const stale = [];
  for (let i = 0; i < style.length; i++) {
    const name = style.item(i);
    if ((name.startsWith(RADIUS_PREFIX) || name.startsWith(SHADOW_PREFIX)) && !(name in vars)) stale.push(name);
  }
  stale.forEach((name) => style.removeProperty(name));
  Object.entries(vars).forEach(([name, value]) =>
    value === null ? style.removeProperty(name) : style.setProperty(name, value)
  );
};
