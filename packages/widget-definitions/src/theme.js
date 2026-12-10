// Theme definition v2: colours live in `colors.<group>.<token>.{light, dark}`. Rows keep the old groups
// (`<group>.colors.<token>`) beside them until a cleanup migration, because older bundles and tooljet-mcp still read
// and write that shape. Shared by the server (read, write, import) and the frontend (CSS variables, colour picker).

const GROUPS = ['brand', 'text', 'surface', 'border', 'systemStatus'];

// Tokens renamed in v2: old name -> v2 name, per group. Strong is the old default border.
const RENAMED = { border: { default: 'strong' } };
// Old tokens v2 drops: nothing reads --cc-disabled-*.
const DROPPED = ['disabled'];
// v2 tokens the old shape never had; kept out of the old groups (the old schema and tooljet-mcp reject them).
const V2_ONLY = { text: ['onSolid'] };

// Built-in border radii and box shadows (the theme design). Locked: editable, never removed; the stable id survives a
// rename. Themes add their own after them. Every id is read after a dot ({{globals.theme.shadows.b300}}), and is in
// --cc-box-shadow-<id>, tj-shadow-<id> and saved widgets, so the shadows are b100..b500 (the design's 100..500), named as their ids. Shadow colour: the box shadow widgets already default to (black at 25%).
const SHADOW_COLOR = '#00000040';
const shadow = (id, y, blur) => ({
  id,
  name: id,
  x: 0,
  y,
  blur,
  spread: 0,
  color: { light: SHADOW_COLOR, dark: SHADOW_COLOR },
  locked: true,
});
export const DEFAULT_BORDER_RADII = [
  { id: 'none', name: 'none', value: 0, locked: true },
  { id: 'small', name: 'Small', value: 2, locked: true },
  { id: 'medium', name: 'Medium', value: 4, locked: true },
  { id: 'large', name: 'Large', value: 6, locked: true },
];
export const DEFAULT_SHADOWS = [
  shadow('none', 0, 0),
  shadow('b100', 1, 1),
  shadow('b200', 2, 4),
  shadow('b300', 4, 8),
  shadow('b400', 8, 16),
  shadow('b500', 16, 24),
];
const LISTS = { borderRadius: DEFAULT_BORDER_RADII, shadows: DEFAULT_SHADOWS };
const copy = (value) => JSON.parse(JSON.stringify(value));
// A theme's own lists, else copies of the built-in ones.
const listsOf = (def) =>
  Object.fromEntries(
    Object.entries(LISTS).map(([key, builtIn]) => [key, Array.isArray(def[key]) ? def[key] : copy(builtIn)])
  );

// Font families a theme can use. The Typography tab (coming soon) will offer more, then font styles (name, size,
// weight, line height, letter spacing) beside the family.
export const FONT_FAMILIES = ['IBM Plex Sans'];
const DEFAULT_FONT_FAMILY = FONT_FAMILIES[0];
// The theme's typography: its own font family, else the old `text.font`, else the default.
const typographyOf = (def) => ({
  ...def.typography,
  fontFamily: def.typography?.fontFamily ?? def.text?.font ?? DEFAULT_FONT_FAMILY,
});

const v2Name = (group, token) => RENAMED[group]?.[token] ?? token;
const oldName = (group, token) =>
  Object.keys(RENAMED[group] || {}).find((old) => RENAMED[group][old] === token) ?? token;

/**
 * Returns the definition with `version: 2`, `colors`, `borderRadius` and `shadows`, keeping every other key (the old
 * groups included). When it already has `colors`, those win; otherwise they are built from the old groups, values
 * copied as stored. Missing lists are the built-in ones. Idempotent; does not mutate its input.
 */
export const toV2 = (definition) => {
  const def = definition || {};
  if (def.colors) return { ...def, version: 2, typography: typographyOf(def), ...listsOf(def) };
  const colors = {};
  GROUPS.forEach((group) => {
    const tokens = def[group]?.colors;
    if (!tokens) return;
    colors[group] = {};
    Object.entries(tokens).forEach(([token, pair]) => {
      if (!DROPPED.includes(token)) colors[group][v2Name(group, token)] = pair;
    });
  });
  return { ...def, version: 2, colors, typography: typographyOf(def), ...listsOf(def) };
};

/**
 * Rewrites the old groups' colours from `colors`, so both shapes agree when a v2 definition is saved. Keeps the old
 * groups' other keys (`border.radius`, which the component packs read) and sets `text.font` to the typography's font
 * family (the old Text schema requires it once `text` is present).
 */
export const withLegacyColors = (definition) => {
  const def = toV2(definition);
  const out = { ...def };
  Object.entries(def.colors).forEach(([group, tokens]) => {
    const colors = {};
    Object.entries(tokens).forEach(([token, pair]) => {
      if (!V2_ONLY[group]?.includes(token)) colors[oldName(group, token)] = pair;
    });
    out[group] = { ...def[group], colors };
  });
  if (out.text) out.text = { ...out.text, font: out.typography.fontFamily };
  return out;
};

/**
 * The definition with every colour of `defaults` it lacks, or has one side of, filled from them, in both shapes. Its own
 * colours are kept, and so are colours only it has (On solid). So a theme stores no half or missing colour, and the
 * editor never shows one.
 * @param {object} definition  a theme definition in either shape
 * @param {object} defaults  the default theme's definition
 */
export const withDefaultColors = (definition, defaults) => {
  const def = toV2(definition);
  const base = toV2(defaults).colors;
  const colors = {};
  new Set([...Object.keys(base), ...Object.keys(def.colors)]).forEach((group) => {
    colors[group] = { ...def.colors[group] };
    Object.entries(base[group] || {}).forEach(([token, pair]) => {
      colors[group][token] = { ...pair, ...def.colors[group]?.[token] };
    });
  });
  return withLegacyColors({ ...def, colors });
};

/**
 * Every colour as `{ group, token, cssVar, light, dark }`. The variable names are the ones saved widgets already
 * point at: `--cc-<old token>-<group>` (Strong stays `--cc-default-border`).
 */
export const themeColorTokens = (definition) =>
  Object.entries(toV2(definition).colors).flatMap(([group, tokens]) =>
    Object.entries(tokens).map(([token, pair]) => ({
      group,
      token,
      cssVar: `--cc-${oldName(group, token)}-${group}`,
      light: pair?.light,
      dark: pair?.dark,
    }))
  );

const samePair = (a, b) => a?.light === b?.light && a?.dark === b?.dark;

// Every built-in item first (the client's version of it, else the default), always locked; then the theme's own.
const withBuiltIns = (list, builtIns) => [
  ...builtIns.map((builtIn) => ({ ...(list.find((item) => item.id === builtIn.id) ?? copy(builtIn)), locked: true })),
  ...list.filter((item) => !builtIns.some((builtIn) => builtIn.id === item.id)),
];

const NOUNS = { borderRadius: 'border radius', shadows: 'box shadow' };
const PLURALS = { borderRadius: 'border radii', shadows: 'box shadows' };
// The most border radii (or shadows) a theme holds, its built-ins included.
export const MAX_THEME_LIST_ITEMS = 100;
/** Whether `name` can name an added border radius or shadow: its id too, so it must follow a dot in a binding. */
export const isValidListName = (name) => typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_]*$/.test(name);
const nameKey = (name) =>
  String(name ?? '')
    .trim()
    .toLowerCase();

/**
 * Why a write's border radii or shadows cannot be saved, else undefined. A name is unique in its list (ignoring case and
 * outer spaces) and set once: an item the theme already has (or a built-in) keeps its name. An id is unique too: it is
 * made from the name, and widgets and {{globals.theme...}} point at it.
 * @param {object} incoming  the definition the client sent
 * @param {object} [stored]  the row's current definition; absent when creating
 */
export const themeListError = (incoming, stored) => {
  for (const [key, builtIns] of Object.entries(LISTS)) {
    const list = incoming?.[key];
    if (!Array.isArray(list)) continue;
    // Counted as saved: a write that leaves out built-ins gets them back.
    if (withBuiltIns(list, builtIns).length > MAX_THEME_LIST_ITEMS)
      return `A theme can have at most ${MAX_THEME_LIST_ITEMS} ${PLURALS[key]}, the built-in ones included`;
    const before = stored ? toV2(stored)[key] : builtIns;
    const seen = new Set();
    const ids = new Set();
    for (const item of list) {
      const name = nameKey(item?.name);
      if (seen.has(name))
        return `Each ${NOUNS[key]} in a theme needs its own name: "${String(item.name).trim()}" is used twice`;
      seen.add(name);
      // The id is what widgets and {{globals.theme...}} point at: one item per id.
      if (ids.has(item?.id)) return `Each ${NOUNS[key]} in a theme needs its own id: "${item.id}" is used twice`;
      ids.add(item?.id);
      // "Custom" is the style dropdown's own choice (the widget's own value), so an item with that id is never used.
      if (item?.id === 'custom' || name === 'custom')
        return `"Custom" is already a choice in the ${NOUNS[key]} dropdown: give the ${NOUNS[key]} another name`;
      // An added item's name is its id, read after a dot: {{globals.theme.borderRadius.cardLarge}}. Built-ins keep
      // their labels (Small, Large) beside ids that read the same way.
      if (!builtIns.some((builtIn) => builtIn.id === item?.id)) {
        if (!isValidListName(item?.name))
          return `"${item?.name ?? ''}" cannot be a ${NOUNS[key]} name: use letters, digits and _, starting with a letter`;
        if (item.id !== item.name) return `A ${NOUNS[key]}'s id must be its name: "${item.name}", not "${item.id}"`;
      }
      const existing = before.find((old) => old.id === item?.id);
      if (existing && existing.name !== item.name)
        return `The name of the ${NOUNS[key]} "${existing.name}" cannot be changed`;
    }
  }
};

/**
 * The definition to save, in both shapes. A client sends back the row it read, which holds both shapes: a new client
 * edits `colors` (its old groups come back stale), an old bundle edits the old groups (its `colors` come back stale),
 * tooljet-mcp sends the old groups alone. Per colour, a `colors` value that differs from the stored row is an edit and
 * wins; otherwise the old groups' value does. A v2-only colour (On solid) keeps its `colors` value, or the stored one
 * when no `colors` is sent.
 * @param {object} incoming  the definition the client sent
 * @param {object} [stored]  the row's current definition; absent when creating
 */
export const resolveThemeWrite = (incoming, stored) => {
  // Border radii and shadows: the lists sent, else the stored ones (a client that does not know them sends none).
  const out = resolveColors(incoming, stored);
  Object.entries(LISTS).forEach(([key, builtIns]) => {
    const list = Array.isArray(incoming?.[key]) ? incoming[key] : toV2(stored)[key];
    out[key] = withBuiltIns(list, builtIns);
  });
  // Font family: the one sent (typography, else an old bundle's text.font), else the stored one.
  const fontFamily =
    incoming?.typography?.fontFamily ??
    incoming?.text?.font ??
    (stored ? toV2(stored).typography.fontFamily : DEFAULT_FONT_FAMILY);
  out.typography = { ...out.typography, fontFamily };
  if (out.text) out.text = { ...out.text, font: fontFamily };
  return out;
};

const resolveColors = (incoming, stored) => {
  const sent = incoming?.colors;
  const before = stored ? toV2(stored).colors : {};
  if (!sent) {
    // Old groups alone (tooljet-mcp): they can't hold a v2-only colour, so carry the stored one over.
    const out = toV2(incoming);
    Object.entries(V2_ONLY).forEach(([group, tokens]) =>
      tokens.forEach((token) => {
        if (before[group]?.[token]) out.colors[group] = { ...out.colors[group], [token]: before[group][token] };
      })
    );
    return withLegacyColors(out);
  }
  const { colors: _ignored, ...oldGroupsOnly } = incoming;
  const fromOldGroups = toV2(oldGroupsOnly).colors;
  const colors = {};
  new Set([...Object.keys(sent), ...Object.keys(fromOldGroups)]).forEach((group) => {
    colors[group] = {};
    const tokens = new Set([...Object.keys(sent[group] || {}), ...Object.keys(fromOldGroups[group] || {})]);
    tokens.forEach((token) => {
      const edited = sent[group]?.[token];
      const old = fromOldGroups[group]?.[token];
      colors[group][token] =
        edited !== undefined && (old === undefined || !samePair(edited, before[group]?.[token])) ? edited : old;
    });
  });
  return withLegacyColors({ ...incoming, colors });
};
