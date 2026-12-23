import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Definition } from '@modules/organization-themes/dto';
import { defaultThemeName, TJDefaultTheme } from '@modules/organization-themes/constants';
import { shippedThemes } from '@modules/organization-themes/constants/shipped-themes';
import { OrganizationThemesUtilService } from '@modules/organization-themes/util.service';
import { toV2 } from '@tooljet/widget-definitions';

/** ToolJet ships a few colour themes beside the basic one, so every workspace can restyle an app in one click. */
describe('shipped themes', () => {
  it("build from the default theme's v2 colors, so they keep working once the old colour groups are gone", () => {
    // The default theme as it will be after the old groups' cleanup: its colours only in `colors`.
    const v2 = toV2(TJDefaultTheme);
    const v2Only = Object.fromEntries(
      Object.entries(v2).map(([key, value]) =>
        ['brand', 'text', 'surface', 'border', 'systemStatus'].includes(key)
          ? [key, Object.fromEntries(Object.entries(value as object).filter(([k]) => k !== 'colors'))]
          : [key, value]
      )
    );
    let fromV2Only: typeof shippedThemes = [];
    jest.isolateModules(() => {
      jest.doMock('@modules/organization-themes/constants', () => ({
        ...jest.requireActual('@modules/organization-themes/constants'),
        TJDefaultTheme: v2Only,
      }));
      fromV2Only = jest.requireActual('@modules/organization-themes/constants/shipped-themes').shippedThemes;
    });
    expect(fromV2Only.map((theme) => toV2(theme.definition).colors)).toEqual(
      shippedThemes.map((theme) => toV2(theme.definition).colors)
    );
  });

  it('are complete, valid theme definitions with distinct names and colours', () => {
    expect(shippedThemes.length).toBeGreaterThanOrEqual(5);
    const names = shippedThemes.map((theme) => theme.name);
    expect(new Set(names).size).toBe(names.length);
    for (const theme of shippedThemes) {
      expect(theme.name.length).toBeGreaterThanOrEqual(5);
      expect(theme.name).not.toBe(defaultThemeName);
      const errors = validateSync(plainToInstance(Definition, theme.definition));
      expect(errors).toEqual([]);
      expect(theme.definition.brand.colors.primary.light).toMatch(/^#[0-9A-F]{6}$/);
      expect(theme.definition.surface.colors.appBackground.light).toMatch(/^#[0-9A-F]{6}$/);
    }
    const primaries = shippedThemes.map((theme) => theme.definition.brand.colors.primary.light);
    expect(new Set(primaries).size).toBe(primaries.length);
  });

  it('are the curated set, each primary dark enough for white button text in both modes', () => {
    // The palette menu approved on 2026-09-12 (Ink, Slate, Navy, Indigo, Emerald, Graphite; ToolJet's own blue covers
    // Blue), plus Rose as the one expressive choice. White text needs 4.5:1 on the primary in light and dark mode.
    expect(shippedThemes.map((theme) => theme.name)).toEqual([
      'ToolJet Ink',
      'ToolJet Slate',
      'ToolJet Navy',
      'ToolJet Indigo',
      'ToolJet Emerald',
      'ToolJet Graphite',
      'ToolJet Rose',
    ]);
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const onWhite = (hex: string) => 1.05 / (luminance(hex) + 0.05);
    for (const theme of shippedThemes) {
      const { light, dark } = theme.definition.brand.colors.primary;
      expect([theme.name, onWhite(light) >= 4.5]).toEqual([theme.name, true]);
      expect([theme.name, onWhite(dark) >= 4.5]).toEqual([theme.name, true]);
    }
  });

  it('tint every neutral towards their primary, keeping text readable in both modes', () => {
    const luminance = (hex: string) => {
      const [r, g, b] = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const neutrals = (d: Definition) => ({
      surface3: d.surface.colors.surface3.light,
      borderWeak: d.border.colors.weak.light,
      borderDefault: d.border.colors.default.light,
      text: d.text.colors.primary.light,
      placeholder: d.text.colors.placeholder.light,
    });
    const basic = neutrals(TJDefaultTheme);
    for (const { name, definition } of shippedThemes) {
      // Every neutral differs from the basic theme's, so switching themes changes an app built only from neutrals.
      for (const [key, value] of Object.entries(neutrals(definition))) {
        expect([name, key, value !== basic[key as keyof typeof basic]]).toEqual([name, key, true]);
      }
      const { text, surface } = definition;
      for (const mode of ['light', 'dark'] as const) {
        for (const background of [surface.colors.surface1[mode], surface.colors.appBackground[mode]]) {
          expect([name, mode, contrast(text.colors.primary[mode], background) >= 7]).toEqual([name, mode, true]);
          expect([name, mode, contrast(text.colors.placeholder[mode], background) >= 4.5]).toEqual([name, mode, true]);
        }
      }
    }
  });

  it('are created for a new workspace beside the basic ToolJet theme', async () => {
    const saved: any[] = [];
    const manager: any = {
      create: (_entity: unknown, values: any) => values,
      save: async (values: any) => {
        const rows = Array.isArray(values) ? values : [values];
        saved.push(...rows);
        return values;
      },
    };
    const service = new OrganizationThemesUtilService({} as any);
    const basic = await service.createDefaultTheme(manager, 'org-1');
    expect(basic).toMatchObject({ name: defaultThemeName, isDefault: true, isBasic: true });
    const shipped = saved.filter((row) => row.name !== defaultThemeName);
    expect(shipped.map((row) => row.name)).toEqual(shippedThemes.map((theme) => theme.name));
    for (const row of shipped) expect(row).toMatchObject({ organizationId: 'org-1', isDefault: false, isBasic: false });
  });

  // Theme definition v2: rows hold `colors` beside the old groups until a cleanup migration, so new rows do too.
  it('are created in both theme shapes, the old groups unchanged and in their order', async () => {
    const saved: any[] = [];
    const manager: any = {
      create: (_entity: unknown, values: any) => values,
      save: async (row: any) => saved.push(row),
    };
    await new OrganizationThemesUtilService({} as any).createDefaultTheme(manager, 'org-1');

    const constants = [TJDefaultTheme, ...shippedThemes.map((theme) => theme.definition)];
    expect(saved).toHaveLength(constants.length);
    saved.forEach(({ definition }, i) => {
      expect(definition.version).toBe(2);
      expect(definition.colors).toEqual(toV2(constants[i]).colors);
      for (const group of ['brand', 'text', 'border', 'systemStatus', 'surface'])
        expect(definition[group]).toEqual(constants[i][group]);
      expect(Object.keys(definition.border)).toEqual(['radius', 'colors']);
    });
  });

  // Seven older migrations insert or match these constants (RetuneShippedThemeNeutrals compares stored rows to them
  // exactly), so they stay in the old shape; rows get v2 where they are created.
  it('keep the default constants in the old shape the older migrations match on', () => {
    for (const definition of [TJDefaultTheme, ...shippedThemes.map((theme) => theme.definition)]) {
      expect(definition).not.toHaveProperty('colors');
      expect(definition).not.toHaveProperty('version');
    }
  });
});
