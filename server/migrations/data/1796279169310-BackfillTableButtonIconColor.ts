import { QueryRunner } from 'typeorm';
import { deleteAppHistoryForStructuralMigration } from '@helpers/migration.helper';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'BackfillTableButtonIconColor1796279169310';
const BATCH_SIZE = 2000;
const NO_ID = '00000000-0000-0000-0000-000000000000';
const OLD_DEFAULT_ICON_COLOR = 'var(--cc-default-icon)';
const SOLID_ICON_COLOR = '#FFFFFF';
/** Narrows candidates with a plain text match: `::jsonb` fails on an escaped NUL or half an emoji in the column. */
const CANDIDATES = `type = 'Table' AND properties::text LIKE '%cc-default-icon%'`;

type TableRow = { id: string; properties: string };
type TableButton = { buttonType?: unknown; buttonIconColor?: unknown };
type TableColumn = { columnType?: unknown; buttons?: unknown };

function parseProperties({ id, properties }: TableRow): { columns?: { value?: unknown } } {
  try {
    return JSON.parse(properties) ?? {};
  } catch {
    throw new Error(`${MIGRATION_NAME}: Could not parse properties of component ${id}`);
  }
}

/** Whitens the icon of every solid button still on the old default; returns whether anything changed. */
function whitenSolidButtonIcons(properties: { columns?: { value?: unknown } }): boolean {
  const columns = properties.columns?.value;
  if (!Array.isArray(columns)) return false;
  let changed = false;
  for (const column of columns as TableColumn[]) {
    if (column?.columnType !== 'button' || !Array.isArray(column.buttons)) continue;
    for (const button of column.buttons as TableButton[]) {
      if (button?.buttonType !== 'outline' && button?.buttonIconColor === OLD_DEFAULT_ICON_COLOR) {
        button.buttonIconColor = SOLID_ICON_COLOR;
        changed = true;
      }
    }
  }
  return changed;
}

/**
 * Every Table button-column button used to be created with the icon colour `var(--cc-default-icon)`, and a solid
 * button drew that value white. The button column now draws the saved colour as is, so a builder who picks the grey
 * Icon/Default swatch gets grey. This writes `#FFFFFF` onto the solid buttons saved with the old default so they keep
 * their white icon. The previous release draws `#FFFFFF` white on a solid button too, so a rollback looks the same.
 * Old exports get the same rewrite on import (`migrateProperties()` in app-import-export.service.ts).
 */
export class BackfillTableButtonIconColor1796279169310 implements DataMigration {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const action = 'Whiten old-default icons on solid Table buttons';
    const [{ count }] = await queryRunner.query(`SELECT COUNT(*) FROM components WHERE ${CANDIDATES}`);
    const total = parseInt(count, 10);
    console.log(`${MIGRATION_NAME}: [START] ${action}: ${total}`);

    const touchedVersions = new Set<string>();
    let lastId = NO_ID;
    let scanned = 0;
    let updated = 0;

    while (true) {
      const rows: TableRow[] = await queryRunner.query(
        `SELECT id, properties::text AS properties FROM components
          WHERE ${CANDIDATES} AND id > $1
          ORDER BY id
          LIMIT $2`,
        [lastId, BATCH_SIZE]
      );
      if (rows.length === 0) break;
      lastId = rows[rows.length - 1].id;
      scanned += rows.length;

      const ids: string[] = [];
      const texts: string[] = [];
      for (const row of rows) {
        const properties = parseProperties(row);
        if (!whitenSolidButtonIcons(properties)) continue;
        ids.push(row.id);
        texts.push(JSON.stringify(properties));
      }

      if (ids.length > 0) {
        await queryRunner.query(
          `UPDATE components c
              SET properties = v.properties::json
             FROM unnest($1::uuid[], $2::text[]) AS v(id, properties)
            WHERE c.id = v.id`,
          [ids, texts]
        );
        const versions: { app_version_id: string }[] = await queryRunner.query(
          `SELECT DISTINCT p.app_version_id FROM components c JOIN pages p ON p.id = c.page_id
            WHERE c.id = ANY($1::uuid[])`,
          [ids]
        );
        versions.forEach(({ app_version_id }) => app_version_id && touchedVersions.add(app_version_id));
        updated += ids.length;
      }

      console.log(`${MIGRATION_NAME}: [PROGRESS] ${scanned}/${total} (${((scanned / total) * 100).toFixed(1)}%)`);
    }

    // A snapshot taken before this ran still holds the old default, which would turn those icons grey on restore.
    if (touchedVersions.size > 0) {
      await deleteAppHistoryForStructuralMigration(
        queryRunner.manager,
        { appVersionIds: [...touchedVersions] },
        MIGRATION_NAME
      );
    }
    console.log(`${MIGRATION_NAME}: [SUCCESS] ${action} finished. Updated: ${updated}`);
  }

  public async down(): Promise<void> {
    // Not reversed: a rewritten `#FFFFFF` can't be told apart from one a builder picked, and both releases draw it
    // white on a solid button, so leaving it changes nothing.
  }
}
