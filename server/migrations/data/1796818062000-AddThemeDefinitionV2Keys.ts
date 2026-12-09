import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'AddThemeDefinitionV2Keys1796818062000';

type Pair = { light?: string; dark?: string };
type Definition = Record<string, unknown> & {
  version?: number;
  colors?: unknown;
  typography?: { fontFamily?: string };
  text?: { font?: string };
};

// Frozen copy of the old-to-v2 colour conversion in packages/widget-definitions/src/theme.js (toV2), so later changes
// there do not change what this migration writes. The default border is v2's Strong; `disabled` tokens are dropped
// (nothing reads --cc-disabled-*).
const GROUPS = ['brand', 'text', 'surface', 'border', 'systemStatus'];
const RENAMED: Record<string, Record<string, string>> = { border: { default: 'strong' } };

const v2Colors = (definition: Definition): Record<string, Record<string, Pair>> => {
  const colors: Record<string, Record<string, Pair>> = {};
  GROUPS.forEach((group) => {
    const tokens = (definition[group] as { colors?: Record<string, Pair> } | undefined)?.colors;
    if (!tokens) return;
    colors[group] = {};
    Object.entries(tokens).forEach(([token, pair]) => {
      if (token !== 'disabled') colors[group][RENAMED[group]?.[token] ?? token] = pair;
    });
  });
  return colors;
};

// Frozen copy of the built-in border radii and box shadows and the default font family in theme.js (DEFAULT_BORDER_RADII,
// DEFAULT_SHADOWS, FONT_FAMILIES), for the same reason.
const SHADOW_COLOR = { light: '#00000040', dark: '#00000040' };
const shadow = (id: string, y: number, blur: number) => ({
  id,
  name: id === 'none' ? 'None' : id,
  x: 0,
  y,
  blur,
  spread: 0,
  color: { ...SHADOW_COLOR },
  locked: true,
});
const builtInRadii = () => [
  { id: 'none', name: 'None', value: 0, locked: true },
  { id: 'small', name: 'Small', value: 2, locked: true },
  { id: 'medium', name: 'Medium', value: 4, locked: true },
  { id: 'large', name: 'Large', value: 6, locked: true },
];
const builtInShadows = () => [
  shadow('none', 0, 0),
  shadow('100', 1, 1),
  shadow('200', 2, 4),
  shadow('300', 4, 8),
  shadow('400', 8, 16),
  shadow('500', 16, 24),
];
const DEFAULT_FONT_FAMILY = 'IBM Plex Sans';

/** The keys a theme lacks, appended in v2 order (version, colors, typography, borderRadius, shadows); null when it has
 *  them all. `text.font` mirrors the font family (the old Text schema requires it once `text` is present). */
const withV2Keys = (definition: Definition): Definition | null => {
  const out: Definition = { ...definition };
  if (definition.version !== 2 && !definition.colors) Object.assign(out, { version: 2, colors: v2Colors(definition) });
  const fontFamily = definition.typography?.fontFamily ?? definition.text?.font ?? DEFAULT_FONT_FAMILY;
  if (!definition.typography?.fontFamily) out.typography = { ...definition.typography, fontFamily };
  if (!Array.isArray(definition.borderRadius)) out.borderRadius = builtInRadii();
  if (!Array.isArray(definition.shadows)) out.shadows = builtInShadows();
  if (definition.text && !definition.text.font) out.text = { ...definition.text, font: fontFamily };
  return JSON.stringify(out) === JSON.stringify(definition) ? null : out;
};

/** Theme definition v2: gives every theme `version: 2`, `colors.<group>.<token>.{light, dark}`, `typography` and its
 *  `borderRadius` / `shadows` lists (the built-in ones) beside its old `<group>.colors` groups, which stay until a
 *  cleanup migration (old bundles and tooljet-mcp read them; every write keeps both shapes in step, organization-themes
 *  AGENTS.md). Only adds keys, and only the ones a row lacks (a v2 row saved before this ran keeps its colours).
 *  - The column is json and the old theme loader depends on its key order (border.radius before border.colors), so
 *    rows are read as text, parsed here, and written back as json with the new keys appended.
 *  - A row saved while this runs is not overwritten: the update matches the text as read.
 *  - updated_at is left alone (the theme list sorts by it). The viewer-cache trigger on organization_themes still
 *    refreshes released apps once, with no visible change. */
export class AddThemeDefinitionV2Keys1796818062000 implements DataMigration {
  static readonly BATCH_SIZE = 500;

  public async up(queryRunner: QueryRunner): Promise<void> {
    const [{ count }] = await queryRunner.manager.query(`SELECT COUNT(*) AS count FROM organization_themes`);
    const total = Number(count);
    console.log(
      `${MIGRATION_NAME}: [START] Add v2 colours, typography, border radii and shadows to theme definitions: ${total}`
    );

    let after: string | null = null;
    let seen = 0;
    for (;;) {
      const rows: Array<{ id: string; definition: string }> = await queryRunner.manager.query(
        `SELECT id, definition::text AS definition FROM organization_themes
          WHERE ($1::uuid IS NULL OR id > $1::uuid) ORDER BY id LIMIT $2`,
        [after, AddThemeDefinitionV2Keys1796818062000.BATCH_SIZE]
      );
      if (!rows.length) break;
      after = rows[rows.length - 1].id;
      seen += rows.length;

      const updates = rows.flatMap(({ id, definition: original }) => {
        const definition = withV2Keys(JSON.parse(original) as Definition);
        return definition ? [{ id, original, definition }] : [];
      });
      if (updates.length) {
        await queryRunner.manager.query(
          `UPDATE organization_themes AS t
              SET definition = v.definition
             FROM json_to_recordset($1::json) AS v(id uuid, original text, definition json)
            WHERE t.id = v.id AND t.definition::text = v.original`,
          [JSON.stringify(updates)]
        );
      }
      console.log(`${MIGRATION_NAME}: [PROGRESS] ${seen}/${total} (${Math.round((seen / Math.max(total, 1)) * 100)}%)`);
    }
    console.log(
      `${MIGRATION_NAME}: [SUCCESS] Add v2 colours, typography, border radii and shadows to theme definitions finished.`
    );
  }

  public async down(): Promise<void> {
    // Not reversed: the old groups were never changed (only a missing text.font was added), so old code reads them as
    // before, and dropping `colors`, `typography` or the lists would lose values edited since.
  }
}
