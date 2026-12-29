/** @jest-environment node */
import camelCase from 'lodash/camelCase';
import {
  toV2,
  withLegacyColors,
  themeColorTokens,
  resolveThemeWrite,
  themeListError,
  FONT_FAMILIES,
  withDefaultColors,
  MAX_THEME_LIST_ITEMS,
  DEFAULT_BORDER_RADII,
  DEFAULT_SHADOWS,
} from '@tooljet/widget-definitions';
import { baseTheme } from '@/AppBuilder/_stores/utils';

// Theme definition v2 (docs: custom theme v2, §10). Colours move to `colors.<group>.<token>.{light, dark}`; rows keep
// the old groups beside them until a cleanup migration, so both shapes have to agree and the CSS variable names every
// saved widget points at (`var(--cc-primary-brand)`) must not change.

const legacy = baseTheme.definition;

// A saved custom theme: an 8-digit hex the editor writes, and the `disabled` tokens the old DTO allows.
const rose = {
  brand: { colors: { primary: { light: '#BE123C', dark: '#E11D48' } } },
  text: {
    font: 'IBM Plex Sans',
    colors: {
      primary: { light: '#f8e71cff', dark: '#417505ff' },
      placeholder: { light: '#776472', dark: '#998994' },
      disabled: { light: '#aaaaaa', dark: '#555555' },
    },
  },
  border: {
    radius: { default: 6, small: 0, large: 0 },
    colors: {
      default: { light: '#CABAC3', dark: '#503E4B' },
      weak: { light: '#E0D2DA', dark: '#3D2E38' },
      disabled: { light: '#bbbbbb', dark: '#444444' },
    },
  },
  systemStatus: { colors: { success: { light: '#1E823B', dark: '#318344' } } },
  surface: { colors: { appBackground: { light: '#FAF6F7', dark: '#161012' } } },
};

// What useAppData writes for an old-shape theme today, minus the `disabled` tokens no widget reads (the oracle for
// "a saved app looks the same").
const variablesToday = (definition, mode) => {
  const out = {};
  Object.entries(definition).forEach(([group, section]) =>
    Object.entries(section.colors || {}).forEach(([token, pair]) => {
      if (token !== 'disabled') out[`--cc-${camelCase(token)}-${camelCase(group)}`] = pair[mode];
    })
  );
  return out;
};
const variablesFrom = (definition, mode) =>
  Object.fromEntries(themeColorTokens(definition).map((t) => [t.cssVar, t[mode]]));

describe('toV2', () => {
  it('moves the old colour groups under colors, keeping every value as stored', () => {
    expect(toV2(rose).colors).toEqual({
      brand: { primary: { light: '#BE123C', dark: '#E11D48' } },
      text: {
        primary: { light: '#f8e71cff', dark: '#417505ff' },
        placeholder: { light: '#776472', dark: '#998994' },
      },
      border: {
        default: { light: '#CABAC3', dark: '#503E4B' },
        weak: { light: '#E0D2DA', dark: '#3D2E38' },
      },
      systemStatus: { success: { light: '#1E823B', dark: '#318344' } },
      surface: { appBackground: { light: '#FAF6F7', dark: '#161012' } },
    });
  });

  it('marks the shape and keeps the old groups beside it (old bundles still read them)', () => {
    const v2 = toV2(rose);
    expect(v2.version).toBe(2);
    ['brand', 'text', 'border', 'systemStatus', 'surface'].forEach((group) => expect(v2[group]).toEqual(rose[group]));
  });

  it('is idempotent and leaves its input untouched', () => {
    const input = structuredClone(rose);
    const once = toV2(input);
    expect(toV2(once)).toEqual(once);
    expect(input).not.toHaveProperty('version');
    expect(input).not.toHaveProperty('colors');
    withLegacyColors(once);
    expect(once.colors).toEqual(toV2(rose).colors);
  });

  it('takes colors as the source of truth when a definition already has them', () => {
    const edited = { ...toV2(rose), colors: { brand: { primary: { light: '#000000', dark: '#111111' } } } };
    expect(toV2(edited).colors).toEqual({ brand: { primary: { light: '#000000', dark: '#111111' } } });
  });

  it('handles a missing or empty definition', () => {
    expect(toV2(undefined)).toMatchObject({ version: 2, colors: {} });
    expect(toV2({})).toMatchObject({ version: 2, colors: {} });
  });
});

describe('withLegacyColors', () => {
  it('rewrites the old groups from colors, so both shapes agree after a save', () => {
    const edited = toV2(rose);
    edited.colors.brand.primary = { light: '#000000', dark: '#111111' };
    edited.colors.border.default = { light: '#222222', dark: '#333333' };
    const saved = withLegacyColors(edited);
    expect(saved.brand.colors.primary).toEqual({ light: '#000000', dark: '#111111' });
    expect(saved.border.colors.default).toEqual({ light: '#222222', dark: '#333333' });
    expect(saved.colors).toEqual(edited.colors);
  });

  it('keeps the old non-colour keys the component packs read (font, radius)', () => {
    const saved = withLegacyColors(toV2(rose));
    expect(saved.text.font).toBe('IBM Plex Sans');
    expect(saved.border.radius).toEqual({ default: 6, small: 0, large: 0 });
  });

  it('leaves On solid out of the old groups (the old schema, and tooljet-mcp, reject unknown tokens)', () => {
    const v2 = toV2(rose);
    v2.colors.text.onSolid = { light: '#ffffff', dark: '#ffffff' };
    expect(withLegacyColors(v2).text.colors).not.toHaveProperty('onSolid');
  });

  it('round-trips an old definition (bar the unused disabled tokens)', () => {
    const roundTrip = withLegacyColors(toV2(legacy));
    ['brand', 'text', 'border', 'systemStatus', 'surface'].forEach((group) =>
      expect(roundTrip[group]).toEqual(legacy[group])
    );
  });
});

// What the server saves. A stored row holds both shapes, and so does whatever a client read from it: a new client
// edits `colors` (its old groups come back stale), an old bundle edits the old groups (its `colors` come back stale),
// tooljet-mcp sends the old groups alone. A colour counts as edited in `colors` only when it differs from the row.
describe('resolveThemeWrite', () => {
  const black = { light: '#000000', dark: '#111111' };
  const stored = () => withLegacyColors(rose);

  it('saves a new theme in both shapes, colors first', () => {
    const saved = resolveThemeWrite({ ...toV2(rose), colors: { ...toV2(rose).colors, brand: { primary: black } } });
    expect(saved.colors.brand.primary).toEqual(black);
    expect(saved.brand.colors.primary).toEqual(black);
  });

  it('keeps an edit made in colors by a new client', () => {
    const sent = stored();
    sent.colors = { ...sent.colors, brand: { primary: black } };
    const saved = resolveThemeWrite(sent, stored());
    expect(saved.colors.brand.primary).toEqual(black);
    expect(saved.brand.colors.primary).toEqual(black);
  });

  it('keeps an edit made in the old groups by an old bundle that sent stale colors back', () => {
    const sent = stored();
    sent.brand = { colors: { ...sent.brand.colors, primary: black } };
    const saved = resolveThemeWrite(sent, stored());
    expect(saved.colors.brand.primary).toEqual(black);
    expect(saved.brand.colors.primary).toEqual(black);
  });

  it('keeps On solid when an old bundle saves', () => {
    const row = stored();
    row.colors.text.onSolid = { light: '#ffffff', dark: '#ffffff' };
    const sent = structuredClone(row);
    sent.brand = { colors: { ...sent.brand.colors, primary: black } };
    expect(resolveThemeWrite(sent, row).colors.text.onSolid).toEqual({ light: '#ffffff', dark: '#ffffff' });
  });

  it('converts the old groups alone (tooljet-mcp) into both shapes', () => {
    const sent = structuredClone(rose);
    sent.brand.colors.primary = black;
    const saved = resolveThemeWrite(sent, stored());
    expect(saved.version).toBe(2);
    expect(saved.colors.brand.primary).toEqual(black);
    expect(saved.brand.colors.primary).toEqual(black);
  });

  it('keeps On solid when tooljet-mcp saves the old groups alone', () => {
    const row = stored();
    row.colors.text.onSolid = { light: '#ffffff', dark: '#ffffff' };
    const sent = structuredClone(rose);
    sent.brand.colors.primary = black;
    const saved = resolveThemeWrite(sent, row);
    expect(saved.colors.text.onSolid).toEqual({ light: '#ffffff', dark: '#ffffff' });
    expect(saved.colors.brand.primary).toEqual(black);
    expect(saved.text.colors).not.toHaveProperty('onSolid');
  });

  it('creates a theme from the old groups alone without inventing On solid', () => {
    expect(resolveThemeWrite(structuredClone(rose)).colors.text).not.toHaveProperty('onSolid');
  });

  // The old border.radius is what component packs, the shadcn Table look and React apps read (--cc-radius-*). A write
  // that leaves it out (a partial API or tooljet-mcp save of the colours) must not drop it: they would fall back to 6px.
  it('keeps the stored border.radius when a write leaves it out', () => {
    const row = stored();
    row.border = { ...row.border, radius: { default: 8, small: 4, large: 12 } };
    const sent = structuredClone(rose);
    sent.brand.colors.primary = black;
    delete sent.border.radius;
    const saved = resolveThemeWrite(sent, row);
    expect(saved.border.radius).toEqual({ default: 8, small: 4, large: 12 });
    expect(saved.colors.brand.primary).toEqual(black);
  });

  it('keeps the stored border.radius when a write sends no border group at all', () => {
    const row = stored();
    row.border = { ...row.border, radius: { default: 8, small: 4, large: 12 } };
    const saved = resolveThemeWrite({ brand: { colors: { primary: black } } }, row);
    expect(saved.border.radius).toEqual({ default: 8, small: 4, large: 12 });
  });

  it('saves the border.radius a write sends', () => {
    const row = stored();
    row.border = { ...row.border, radius: { default: 8, small: 4, large: 12 } };
    const sent = structuredClone(rose);
    sent.border = { ...sent.border, radius: { default: 14, small: 0, large: 0 } };
    expect(resolveThemeWrite(sent, row).border.radius).toEqual({ default: 14, small: 0, large: 0 });
  });
});

describe('themeColorTokens', () => {
  it.each(['light', 'dark'])('writes the same %s-mode variables as today for an old theme', (mode) => {
    expect(variablesFrom(legacy, mode)).toEqual(variablesToday(legacy, mode));
    expect(variablesFrom(rose, mode)).toEqual(variablesToday(rose, mode));
  });

  it('keeps the default border as default in v2, named --cc-default-border as saved widgets expect', () => {
    expect(toV2(rose).colors.border).toEqual({ default: rose.border.colors.default, weak: rose.border.colors.weak });
    const border = themeColorTokens(rose).find((t) => t.group === 'border' && t.token === 'default');
    expect(border.cssVar).toBe('--cc-default-border');
  });

  it('gives On solid its own variable', () => {
    const v2 = toV2(rose);
    v2.colors.text.onSolid = { light: '#ffffff', dark: '#0a0a0a' };
    expect(variablesFrom(v2, 'dark')['--cc-onSolid-text']).toBe('#0a0a0a');
  });

  it('lists only colours, never the font or radius (no junk variables)', () => {
    const tokens = themeColorTokens(rose);
    expect(tokens).toHaveLength(7);
    tokens.forEach((t) => {
      expect(t.light).toMatch(/^#/);
      expect(t.dark).toMatch(/^#/);
    });
  });
});

// Theme definition v2 border radii and box shadows: named lists the theme editor shows. Built-in items (from the
// design) are locked: editable, never removed, keyed by a stable id so renaming one does not break a reference.
describe('border radius and box shadow lists', () => {
  const custom8 = { id: 'c-8', name: 'Rounded', value: 8 };
  const customShadow = {
    id: 'c-s',
    name: 'Card',
    x: 0,
    y: 1,
    blur: 3,
    spread: 0,
    color: { light: '#00000040', dark: '#00000080' },
  };

  it('has the designed built-in radii and shadows, all locked', () => {
    expect(DEFAULT_BORDER_RADII.map(({ id, name, value }) => [id, name, value])).toEqual([
      ['none', 'none', 0],
      ['small', 'small', 2],
      ['medium', 'medium', 4],
      ['large', 'large', 6],
    ]);
    expect(DEFAULT_SHADOWS.map(({ id, name, x, y, blur, spread }) => [id, name, x, y, blur, spread])).toEqual([
      ['none', 'none', 0, 0, 0, 0],
      // Named as their ids, read after a dot ({{globals.theme.shadows.b300}}): a bare number cannot be.
      ['b100', 'b100', 0, 1, 1, 0],
      ['b200', 'b200', 0, 2, 4, 0],
      ['b300', 'b300', 0, 4, 8, 0],
      ['b400', 'b400', 0, 8, 16, 0],
      ['b500', 'b500', 0, 16, 24, 0],
    ]);
    // Each step is its own elevation (ToolJet's --elevation-100..500-box-shadow offsets and blurs).
    const looks = DEFAULT_SHADOWS.map(({ x, y, blur, spread }) => `${x} ${y} ${blur} ${spread}`);
    expect(new Set(looks).size).toBe(looks.length);
    DEFAULT_SHADOWS.forEach((s) => expect(s.color).toEqual({ light: expect.any(String), dark: expect.any(String) }));
    [...DEFAULT_BORDER_RADII, ...DEFAULT_SHADOWS].forEach((item) => expect(item.locked).toBe(true));
  });

  it("gives a theme without lists the built-in ones, and keeps a theme's own", () => {
    const v2 = toV2(rose);
    expect(v2.borderRadius).toEqual(DEFAULT_BORDER_RADII);
    expect(v2.shadows).toEqual(DEFAULT_SHADOWS);
    const own = toV2({ ...rose, borderRadius: [...DEFAULT_BORDER_RADII, custom8] });
    expect(own.borderRadius).toEqual([...DEFAULT_BORDER_RADII, custom8]);
    expect(toV2(own)).toEqual(own);
  });

  it('does not share the built-in lists between themes', () => {
    toV2(rose).borderRadius[0].value = 99;
    expect(DEFAULT_BORDER_RADII[0].value).toBe(0);
  });

  describe('saving', () => {
    const stored = () =>
      resolveThemeWrite({
        ...rose,
        borderRadius: [...DEFAULT_BORDER_RADII, custom8],
        shadows: [...DEFAULT_SHADOWS, customShadow],
      });

    it('keeps added and edited items', () => {
      const sent = stored();
      sent.borderRadius = sent.borderRadius.map((r) => (r.id === 'medium' ? { ...r, name: 'Mid', value: 5 } : r));
      const saved = resolveThemeWrite(sent, stored());
      expect(saved.borderRadius.find((r) => r.id === 'medium')).toMatchObject({ name: 'Mid', value: 5, locked: true });
      expect(saved.borderRadius).toContainEqual(custom8);
      expect(saved.shadows).toContainEqual(customShadow);
    });

    it('keeps the stored lists when a client sends none (tooljet-mcp, an old bundle)', () => {
      const saved = resolveThemeWrite(structuredClone(rose), stored());
      expect(saved.borderRadius).toEqual(stored().borderRadius);
      expect(saved.shadows).toEqual(stored().shadows);
    });

    it('puts back a built-in item a client left out, built-ins first, and keeps it locked', () => {
      const sent = stored();
      sent.borderRadius = [custom8, ...sent.borderRadius.filter((r) => r.id !== 'small' && r.id !== 'c-8')];
      sent.shadows = sent.shadows.map((s) => ({ ...s, locked: false }));
      const saved = resolveThemeWrite(sent, stored());
      expect(saved.borderRadius.map((r) => r.id)).toEqual(['none', 'small', 'medium', 'large', 'c-8']);
      saved.shadows.filter((s) => s.id !== 'c-s').forEach((s) => expect(s.locked).toBe(true));
    });
  });
});

describe('themeListError', () => {
  // "Custom" is the style dropdown's own choice: a theme item with that id or name could never be picked.
  it.each([
    ['borderRadius', { id: 'custom', name: 'Custom', value: 30 }],
    ['borderRadius', { id: 'c-1', name: ' custom ', value: 30 }],
    ['shadows', { id: 'custom', name: 'Glow', x: 0, y: 0, blur: 4, spread: 0, color: '#000000' }],
  ])('refuses a %s item that clashes with Custom', (key, item) => {
    const defaults = key === 'borderRadius' ? DEFAULT_BORDER_RADII : DEFAULT_SHADOWS;
    expect(themeListError({ [key]: [...defaults, item] })).toMatch(/"Custom"/);
  });

  // TH-05: an id is what widgets and {{globals.theme.borderRadius.<id>}} point at, so two items cannot share one.
  it.each([
    [
      'borderRadius',
      [
        { id: 'x', name: 'x', value: 1 },
        { id: 'x', name: 'x', value: 2 },
      ],
    ],
    ['borderRadius', [{ id: 'large', name: 'Big', value: 9 }]],
    [
      'shadows',
      [
        { id: 's', name: 's', x: 0, y: 0, blur: 4, spread: 0 },
        { id: 's', name: 's', x: 0, y: 0, blur: 8, spread: 0 },
      ],
    ],
  ])('refuses two %s items with the same id, a built-in one included', (key, extra) => {
    const defaults = key === 'borderRadius' ? DEFAULT_BORDER_RADII : DEFAULT_SHADOWS;
    expect(themeListError({ [key]: [...defaults, ...extra] })).toMatch(/is used twice/);
  });

  // TH-09: the server puts missing built-ins back, so the limit counts the list as it will be saved.
  describe('list size', () => {
    const custom = (n) => Array.from({ length: n }, (_, i) => ({ id: `c${i}`, name: `c${i}`, value: i }));
    const withoutMediumAndLarge = DEFAULT_BORDER_RADII.filter((r) => !['medium', 'large'].includes(r.id));

    it('refuses a list that leaves out built-ins and would pass the limit once they are put back', () => {
      const list = [...withoutMediumAndLarge, ...custom(MAX_THEME_LIST_ITEMS - withoutMediumAndLarge.length)];
      expect(list).toHaveLength(MAX_THEME_LIST_ITEMS);
      expect(themeListError({ borderRadius: list })).toMatch(/at most 100 border radii/);
    });

    it('accepts a list of exactly the limit, built-ins included', () => {
      const list = [...DEFAULT_BORDER_RADII, ...custom(MAX_THEME_LIST_ITEMS - DEFAULT_BORDER_RADII.length)];
      expect(themeListError({ borderRadius: list })).toBeUndefined();
    });

    it('counts shadows the same way', () => {
      const shadows = Array.from({ length: MAX_THEME_LIST_ITEMS }, (_, i) => ({
        ...DEFAULT_SHADOWS[1],
        id: `s${i}`,
        name: `s${i}`,
      }));
      expect(themeListError({ shadows })).toMatch(/at most 100 box shadows/);
    });
  });

  // TH-13: an added item's name is its id, read after a dot: {{globals.theme.borderRadius.cardLarge}}. A name that
  // is not a JavaScript name (shadows.100, shadows.b-100) makes the binding a syntax error.
  it.each(['cardLarge', 'card_2', 'b600', 'Xl'])('accepts the name %s, with the same id', (name) => {
    expect(themeListError({ borderRadius: [...DEFAULT_BORDER_RADII, { id: name, name, value: 16 }] })).toBeUndefined();
  });

  it.each(['Card large', '2xl', '100', 'b-100', '_card', 'card.large', 'карта', ''])(
    'refuses the name %p, which cannot follow a dot',
    (name) => {
      expect(themeListError({ borderRadius: [...DEFAULT_BORDER_RADII, { id: name, name, value: 16 }] })).toMatch(
        /letters, digits and _/
      );
    }
  );

  it.each([
    ['borderRadius', { id: 'cardLarge', name: 'CardLarge', value: 16 }],
    ['shadows', { ...DEFAULT_SHADOWS[1], id: 'glow', name: 'halo', locked: false }],
  ])('refuses an added %s item whose id is not its name', (key, item) => {
    const defaults = key === 'borderRadius' ? DEFAULT_BORDER_RADII : DEFAULT_SHADOWS;
    expect(themeListError({ [key]: [...defaults, item] })).toMatch(/id must be its name/);
  });

  it('accepts the built-in items, each named as its id', () => {
    expect(themeListError({ borderRadius: DEFAULT_BORDER_RADII, shadows: DEFAULT_SHADOWS })).toBeUndefined();
  });
});

// Typography (the Typography tab is coming soon): a theme's font family; the editor offers FONT_FAMILIES, a theme saved
// earlier may hold any font. Later it gains font styles. The old `text.font` mirrors it for old bundles, tooljet-mcp and the component packs.
describe('typography (font family)', () => {
  const pair = (hex) => ({ light: hex, dark: hex });
  const v2Only = {
    version: 2,
    colors: {
      brand: { primary: pair('#111111') },
      text: { primary: pair('#222222'), placeholder: pair('#333333') },
      surface: { appBackground: pair('#444444') },
      border: { default: pair('#555555'), weak: pair('#666666') },
      systemStatus: { success: pair('#00aa00') },
    },
  };

  it('offers IBM Plex Sans only, for now', () => {
    expect(FONT_FAMILIES).toEqual(['IBM Plex Sans']);
  });

  it('reads the font from typography, else the old text.font, else the default', () => {
    expect(toV2({ typography: { fontFamily: 'IBM Plex Sans' } }).typography).toEqual({ fontFamily: 'IBM Plex Sans' });
    expect(toV2({ text: { font: 'Legacy Font', colors: {} } }).typography.fontFamily).toBe('Legacy Font');
    expect(toV2({}).typography.fontFamily).toBe('IBM Plex Sans');
  });

  // TH-04: a theme created with v2 colours only was stored with `text: { colors }` and no font, which the old DTO
  // requires once `text` is present, so it could never be saved again.
  it('saves a theme created with v2 colours only with the font in both places', () => {
    const saved = resolveThemeWrite(v2Only);
    expect(saved.typography).toEqual({ fontFamily: 'IBM Plex Sans' });
    expect(saved.text.font).toBe('IBM Plex Sans');
  });

  it('keeps the stored font when a write sends none', () => {
    const stored = resolveThemeWrite(v2Only);
    const { typography: _t, ...sentWithoutTypography } = stored;
    const { font: _f, ...textWithoutFont } = sentWithoutTypography.text;
    const saved = resolveThemeWrite(
      { ...sentWithoutTypography, text: textWithoutFont },
      { ...stored, typography: { fontFamily: 'Stored Font' }, text: { ...stored.text, font: 'Stored Font' } }
    );
    expect(saved.typography.fontFamily).toBe('Stored Font');
    expect(saved.text.font).toBe('Stored Font');
  });
});

// TH-15: a theme stores every colour; one it does not define (Secondary on an API-made theme) takes the default theme's.
describe('withDefaultColors', () => {
  const pair = (light, dark = light) => ({ light, dark });
  const partial = { version: 2, colors: { brand: { primary: pair('#111111') }, text: { primary: pair('#222222') } } };

  it('fills the colours a theme lacks from the defaults, in both shapes, keeping its own', () => {
    const out = withDefaultColors(partial, baseTheme.definition);
    const defaults = toV2(baseTheme.definition).colors;
    expect(out.colors.brand.primary).toEqual(pair('#111111'));
    expect(out.colors.brand.secondary).toEqual(defaults.brand.secondary);
    expect(out.colors.surface).toEqual(defaults.surface);
    expect(out.brand.colors.secondary).toEqual(defaults.brand.secondary);
    expect(out.border.colors.default).toEqual(defaults.border.default);
  });

  it('fills a missing side of a colour the theme half defines', () => {
    const half = { version: 2, colors: { brand: { primary: pair('#111111'), secondary: { light: '#ff0000' } } } };
    const out = withDefaultColors(half, baseTheme.definition);
    expect(out.colors.brand.secondary).toEqual({
      light: '#ff0000',
      dark: toV2(baseTheme.definition).colors.brand.secondary.dark,
    });
  });

  it('adds no colour the defaults do not have (On solid stays computed)', () => {
    const out = withDefaultColors(partial, baseTheme.definition);
    expect(out.colors.text.onSolid).toBeUndefined();
  });
});
