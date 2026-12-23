/** @group platform */
/**
 * Theme definition v2 data migration: every organization_themes row gets `version: 2`, `colors`, `typography`, and its
 * `borderRadius` / `shadows` lists beside its old `<group>.colors` groups (kept until a cleanup migration); a row gets
 * only the keys it lacks. The column is json and the old theme loader depends on its
 * key order (border.radius before border.colors), so rows are rewritten as text with the old keys in place.
 */
import { AddThemeDefinitionV2Keys1796818062000 as Migration } from '../../../../migrations/data/1796818062000-AddThemeDefinitionV2Keys';
import { TJDefaultTheme } from '../../../../src/modules/organization-themes/constants';
import { shippedThemes } from '../../../../src/modules/organization-themes/constants/shipped-themes';
import { toV2 } from '@tooljet/widget-definitions';

type Row = { id: string; definition: string };

const rose = {
  brand: { colors: { primary: { light: '#BE123C', dark: '#E11D48' } } },
  text: {
    font: 'IBM Plex Sans',
    colors: {
      primary: { light: '#f8e71cff', dark: '#417505ff' },
      disabled: { light: '#aaaaaa', dark: '#555555' },
    },
  },
  border: {
    radius: { default: 6, small: 0, large: 0 },
    colors: { default: { light: '#CABAC3', dark: '#503E4B' }, weak: { light: '#E0D2DA', dark: '#3D2E38' } },
  },
  systemStatus: { colors: { success: { light: '#1E823B', dark: '#318344' } } },
  surface: { colors: { appBackground: { light: '#FAF6F7', dark: '#161012' } } },
};

const uuid = (i: number) => `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`;

function makeQueryRunner(rows: Row[]) {
  const sorted = [...rows].sort((a, b) => a.id.localeCompare(b.id));
  const updates: Array<{ id: string; original: string; definition: unknown }> = [];
  const query = jest.fn(async (sql: string, params: any[] = []) => {
    if (/SELECT COUNT\(\*\)/.test(sql)) return [{ count: String(rows.length) }];
    if (/SELECT id, definition::text/.test(sql)) {
      const [after, take] = params;
      return sorted.filter((row) => after === null || row.id > after).slice(0, take);
    }
    if (/UPDATE organization_themes/.test(sql)) {
      updates.push(...JSON.parse(params[0]));
      return [];
    }
    throw new Error(`unexpected query: ${sql}`);
  });
  return { queryRunner: { manager: { query } } as any, query, updates };
}

const run = async (rows: Row[]) => {
  const runner = makeQueryRunner(rows);
  await new Migration().up(runner.queryRunner);
  return runner;
};

describe('AddThemeDefinitionV2Keys data migration', () => {
  let logs: string[];
  beforeEach(() => {
    logs = [];
    jest.spyOn(console, 'log').mockImplementation((line: string) => void logs.push(line));
  });
  afterEach(() => jest.restoreAllMocks());

  it('adds version and colors, keeping the old groups, their key order and every value as stored', async () => {
    const original = JSON.stringify(rose);
    const { updates } = await run([{ id: uuid(1), definition: original }]);

    expect(updates).toHaveLength(1);
    const written = updates[0].definition as Record<string, any>;
    expect(Object.keys(written)).toEqual([
      'brand',
      'text',
      'border',
      'systemStatus',
      'surface',
      'version',
      'colors',
      'typography',
      'borderRadius',
      'shadows',
    ]);
    expect(Object.keys(written.border)).toEqual(['radius', 'colors']);
    expect(written.version).toBe(2);
    ['brand', 'text', 'border', 'systemStatus', 'surface'].forEach((group) =>
      expect(written[group]).toEqual((rose as Record<string, unknown>)[group])
    );
    expect(written.colors.text.primary).toEqual({ light: '#f8e71cff', dark: '#417505ff' });
    expect(written.colors.border.default).toEqual({ light: '#CABAC3', dark: '#503E4B' });
    expect(written.colors.border).not.toHaveProperty('strong');
  });

  it('converts exactly as the shared toV2 does today (its frozen copy has not drifted)', async () => {
    const definitions = [rose, TJDefaultTheme, ...shippedThemes.map((theme) => theme.definition)];
    const { updates } = await run(definitions.map((d, i) => ({ id: uuid(i), definition: JSON.stringify(d) })));
    expect(updates).toHaveLength(definitions.length);
    updates.forEach((update, i) => {
      const written = update.definition as Record<string, unknown>;
      const expected = toV2(definitions[i]);
      ['colors', 'typography', 'borderRadius', 'shadows'].forEach((key) => expect(written[key]).toEqual(expected[key]));
    });
  });

  it('takes the font family from the old text.font, else IBM Plex Sans, and puts it in text.font too', async () => {
    const shipped = shippedThemes[0].definition as Record<string, any>;
    const { updates } = await run([
      { id: uuid(1), definition: JSON.stringify({ ...rose, text: { ...rose.text, font: 'Legacy Font' } }) },
      { id: uuid(2), definition: JSON.stringify(shipped) },
    ]);
    const [fromFont, noFont] = updates.map((u) => u.definition as Record<string, any>);
    expect(fromFont.typography).toEqual({ fontFamily: 'Legacy Font' });
    expect(fromFont.text.font).toBe('Legacy Font');
    expect(noFont.typography).toEqual({ fontFamily: 'IBM Plex Sans' });
    expect(noFont.text).toEqual({ ...shipped.text, font: 'IBM Plex Sans' });
  });

  it('gives a row that is already v2 only the keys it lacks, keeping its colours', async () => {
    const colors = { brand: { primary: { light: '#000', dark: '#000' } } };
    const v2 = { ...rose, version: 2, colors };
    const { updates } = await run([{ id: uuid(1), definition: JSON.stringify(v2) }]);
    const written = updates[0].definition as Record<string, any>;
    expect(written.colors).toEqual(colors);
    expect(written.typography).toEqual({ fontFamily: 'IBM Plex Sans' });
    expect(written.borderRadius).toEqual(toV2({}).borderRadius);
    expect(written.shadows).toEqual(toV2({}).shadows);
  });

  // TH-04: a theme created with v2 colours only was stored with `text: { colors }` and no font.
  it('adds the font to a v2-only row whose text group has none', async () => {
    const v2Only = { version: 2, colors: toV2(rose).colors, text: { colors: { primary: rose.text.colors.primary } } };
    const { updates } = await run([{ id: uuid(1), definition: JSON.stringify(v2Only) }]);
    const written = updates[0].definition as Record<string, any>;
    expect(written.text.font).toBe('IBM Plex Sans');
    expect(written.typography).toEqual({ fontFamily: 'IBM Plex Sans' });
  });

  it('leaves a row that already has every key alone, its own lists included', async () => {
    const own = [{ id: 'card', name: 'Card', value: 12 }];
    const complete = { ...toV2(rose), borderRadius: own };
    const { updates } = await run([{ id: uuid(1), definition: JSON.stringify(complete) }]);
    expect(updates).toEqual([]);
  });

  it('only overwrites a row still as it was read (a save during the migration wins)', async () => {
    const original = JSON.stringify(rose);
    const { updates, query } = await run([{ id: uuid(1), definition: original }]);
    expect(updates[0].original).toBe(original);
    const update = query.mock.calls.find(([sql]) => /UPDATE organization_themes/.test(sql))[0];
    expect(update).toMatch(/t\.definition::text = v\.original/);
    expect(update).not.toMatch(/updated_at/);
  });

  it('reads and writes in batches, logging progress', async () => {
    const total = Migration.BATCH_SIZE * 2 + 3;
    const rows = Array.from({ length: total }, (_, i) => ({ id: uuid(i), definition: JSON.stringify(rose) }));
    const { updates, query } = await run(rows);

    expect(updates).toHaveLength(total);
    const updateCalls = query.mock.calls.filter(([sql]) => /UPDATE organization_themes/.test(sql));
    expect(updateCalls).toHaveLength(3);
    expect(logs.some((line) => /\[START\].*: \d+/.test(line))).toBe(true);
    expect(logs.some((line) => new RegExp(`\\[PROGRESS\\] ${total}/${total} \\(100%\\)`).test(line))).toBe(true);
    expect(logs.some((line) => /\[SUCCESS\]/.test(line))).toBe(true);
  });
});
