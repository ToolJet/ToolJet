import { QueryRunner } from 'typeorm';
import { DataMigration } from '../../src/migration-helpers/migration-mode';

const MIGRATION_NAME = 'MigrateAppIconsToLucide1797322000002';

/** Legacy bulk-icon name -> lucide name, as finalised by product. Frozen: a later edit would not re-run. */
const LEGACY_TO_LUCIDE: ReadonlyArray<readonly [string, string]> = [
  ['apps', 'blocks'],
  ['archive', 'briefcase-business'],
  ['floppydisk', 'file-text'],
  ['layers', 'layers'],
  ['folderupload', 'folder-up'],
  ['grid', 'grid-2x2'],
  ['home', 'store'],
  ['sentfast', 'send'],
  ['server', 'rows-3'],
  ['globe', 'globe'],
  ['share', 'share-2'],
  ['shield', 'shield-check'],
  ['sun', 'sun'],
  ['table', 'table-2'],
  ['menuhome', 'house'],
  ['draghandle', 'grip-vertical'],
];

// layers, globe and sun keep their names, so only the names that change are counted and rewritten.
const RENAMES = LEGACY_TO_LUCIDE.filter(([legacy, lucide]) => legacy !== lucide);

/**
 * App icons are stored as lucide names. Rewrites the 16 legacy names on app_versions.icon and apps.icon; empty and
 * unknown values stay as they are. Idempotent: a lucide name is never a key of the map, except `layers`, `globe`
 * and `sun`, which map to themselves.
 */
export class MigrateAppIconsToLucide1797322000002 implements DataMigration {
  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const table of ['app_versions', 'apps']) {
      const [{ count }] = await queryRunner.query(
        `SELECT COUNT(*) FROM ${table} WHERE icon = ANY($1::text[])`,
        [RENAMES.map(([legacy]) => legacy)]
      );
      console.log(`${MIGRATION_NAME}: [START] Rewrite ${table}.icon | Total: ${count}`);
      let done = 0;
      for (const [legacy, lucide] of RENAMES) {
        // The postgres driver answers an UPDATE ... RETURNING with [rows, affectedCount].
        const [, affected]: [unknown[], number] = await queryRunner.query(
          `UPDATE ${table} SET icon = $2 WHERE icon = $1 RETURNING 1`,
          [legacy, lucide]
        );
        done += affected;
        console.log(`${MIGRATION_NAME}: [PROGRESS] ${table} ${done}/${count} (${Math.round((done / Math.max(Number(count), 1)) * 100)}%)`);
      }
      console.log(`${MIGRATION_NAME}: [SUCCESS] Rewrite ${table}.icon finished.`);
    }
  }

  public async down(): Promise<void> {
    // Not reversible without a record of which rows were rewritten: legacy and lucide names share no marker.
    // The previous release renders an unknown icon name with its default.
  }
}
