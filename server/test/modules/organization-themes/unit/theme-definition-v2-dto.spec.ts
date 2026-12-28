/** @group platform */
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Definition } from '@modules/organization-themes/dto';
import { TJDefaultTheme } from '@modules/organization-themes/constants';

/** Theme definition v2 keeps the colours in `colors.<group>.<token>`, beside the old groups until a cleanup migration.
 *  The theme routes validate with `whitelist: true`, which silently drops keys the DTO does not declare, so the DTO has
 *  to know both shapes and keep `colors` and `version`. */
describe('theme definition DTO (v2)', () => {
  const pair = (hex: string) => ({ light: hex, dark: hex });
  const colors = {
    brand: { primary: pair('#111111') },
    text: { primary: pair('#222222'), placeholder: pair('#333333'), onSolid: pair('#ffffff') },
    surface: {
      appBackground: pair('#444444'),
      surface1: pair('#555555'),
      surface2: pair('#666666'),
      surface3: pair('#777777'),
    },
    border: { default: pair('#888888'), weak: pair('#999999') },
    systemStatus: { success: pair('#00aa00'), error: pair('#aa0000'), warning: pair('#aaaa00') },
  };

  // What the routes do: transform, then validate stripping undeclared keys.
  const validate = (definition: unknown) => {
    const instance = plainToInstance(Definition, definition);
    return { errors: validateSync(instance, { whitelist: true }), kept: instance as unknown as Record<string, any> };
  };

  it('accepts the old shape alone (tooljet-mcp and old bundles send it)', () => {
    expect(validate(TJDefaultTheme).errors).toEqual([]);
  });

  it('accepts both shapes together and keeps colors and version through the whitelist', () => {
    const { errors, kept } = validate({ ...TJDefaultTheme, version: 2, colors });
    expect(errors).toEqual([]);
    expect(kept.version).toBe(2);
    expect(kept.colors.text.onSolid).toEqual(pair('#ffffff'));
    expect(kept.colors.border.default).toEqual(pair('#888888'));
  });

  it('accepts colors alone', () => {
    expect(validate({ version: 2, colors }).errors).toEqual([]);
  });

  it('rejects a definition with neither shape', () => {
    expect(validate({ version: 2 }).errors).not.toEqual([]);
  });

  it('rejects a colour that is not a light/dark pair of strings', () => {
    const broken = { ...colors, brand: { primary: { light: 1, dark: '#000000' } } };
    expect(validate({ version: 2, colors: broken }).errors).not.toEqual([]);
  });

  it('rejects an unknown version', () => {
    expect(validate({ ...TJDefaultTheme, version: 3, colors }).errors).not.toEqual([]);
  });

  // TH-07: v2 colours are the whole palette; a missing group would leave apps on another theme's colours.
  it.each(['brand', 'text', 'surface', 'border', 'systemStatus'])(
    'rejects v2 colours without the %s group, naming it',
    (group) => {
      const partial = Object.fromEntries(Object.entries(colors).filter(([key]) => key !== group));
      const messages = JSON.stringify(validate({ version: 2, colors: partial }).errors);
      expect(messages).toContain(`${group} should not be null or undefined`);
    }
  );

  describe('typography', () => {
    it('accepts a font family from the list and keeps it through the whitelist', () => {
      const { errors, kept } = validate({ version: 2, colors, typography: { fontFamily: 'IBM Plex Sans' } });
      expect(errors).toEqual([]);
      expect(kept.typography).toEqual({ fontFamily: 'IBM Plex Sans' });
    });

    // TH-08: a font made of spaces only is as blank as an empty one.
    it.each([
      ['a blank font family', { typography: { fontFamily: '   ' } }],
      ['an empty font family', { typography: { fontFamily: '' } }],
      ['a blank old text.font', { text: { font: '   ', colors: { primary: pair('#222222') } } }],
    ])('rejects %s', (_label, extra) => {
      expect(validate({ version: 2, colors, ...extra }).errors).not.toEqual([]);
    });

    // A theme saved before typography may hold any font in text.font (the old DTO took any string; tooljet-mcp sets
    // one). The v2 migration copies it here, and the editor sends it back on every save: it must still save.
    it('accepts a font family the theme already has, though it is not in the list', () => {
      const { errors, kept } = validate({ version: 2, colors, typography: { fontFamily: 'Inter' } });
      expect(errors).toEqual([]);
      expect(kept.typography).toEqual({ fontFamily: 'Inter' });
    });

    // TH-04: rows saved before typography have `text: { colors }` with no font; they must still save.
    it('accepts an old text group without a font', () => {
      expect(validate({ version: 2, colors, text: { colors: { primary: pair('#222222') } } }).errors).toEqual([]);
    });
  });

  describe('border radii and box shadows', () => {
    const radius = { id: 'c-8', name: 'Rounded', value: 8 };
    const shadow = { id: 'c-s', name: 'Card', x: 0, y: 1, blur: 3, spread: 0, color: pair('#00000040') };
    const withLists = (lists: Record<string, unknown>) => ({ version: 2, colors, ...lists });

    it.each(['#000', '#0008', '#000000', '#00000040', '#ABCDEF'])('accepts the hex shadow colour %s', (hex) => {
      expect(validate(withLists({ shadows: [{ ...shadow, color: pair(hex) }] })).errors).toEqual([]);
    });

    it('accepts them and keeps them through the whitelist', () => {
      const { errors, kept } = validate(withLists({ borderRadius: [radius], shadows: [shadow] }));
      expect(errors).toEqual([]);
      expect(kept.borderRadius).toEqual([radius]);
      expect(kept.shadows).toEqual([shadow]);
    });

    it.each([
      ['a radius without a name', { borderRadius: [{ ...radius, name: '' }] }],
      // TH-08: a name (or id) of spaces only is as blank as an empty one.
      ['a radius named only with spaces', { borderRadius: [{ ...radius, name: '   ' }] }],
      ['a shadow named only with spaces', { shadows: [{ ...shadow, name: ' \t ' }] }],
      ['an item whose id is only spaces', { borderRadius: [{ ...radius, id: '  ' }] }],
      ['a negative radius', { borderRadius: [{ ...radius, value: -1 }] }],
      ['a radius that is not a number', { borderRadius: [{ ...radius, value: '8px' }] }],
      ['a shadow without a dark colour', { shadows: [{ ...shadow, color: { light: '#000000' } }] }],
      ['a shadow with a negative blur', { shadows: [{ ...shadow, blur: -2 }] }],
      // TH-06: a shadow colour must be a colour, and is required.
      ['a shadow without a colour', { shadows: [{ ...shadow, color: undefined }] }],
      [
        'a shadow colour that is not a colour',
        { shadows: [{ ...shadow, color: { light: 'red;}body{display:none', dark: '#000' } }] },
      ],
      ['a shadow colour that is a named colour', { shadows: [{ ...shadow, color: pair('red') }] }],
      ['an item without an id', { borderRadius: [{ name: 'X', value: 1 }] }],
      ['a list that is not a list', { borderRadius: radius }],
    ])('rejects %s', (_label, lists) => {
      expect(validate(withLists(lists)).errors).not.toEqual([]);
    });
  });
});
