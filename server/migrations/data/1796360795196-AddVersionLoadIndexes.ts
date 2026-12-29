import { MigrationInterface, QueryRunner } from 'typeorm';

const MIGRATION_NAME = 'AddVersionLoadIndexes1796360795196';

type Index = { name: string; table: string; column: string };

// Loading a version's definition filters these foreign keys, and Postgres does not index the referencing side:
// each load (and each cascaded version or component delete) scanned the whole table.
const INDEXES: Index[] = [
  { name: 'idx_data_queries_app_version_id', table: 'data_queries', column: 'app_version_id' },
  { name: 'idx_event_handlers_app_version_id', table: 'event_handlers', column: 'app_version_id' },
  { name: 'idx_layouts_component_id', table: 'layouts', column: 'component_id' },
  { name: 'idx_pages_app_version_id', table: 'pages', column: 'app_version_id' },
];

/**
 * Builds the indexes in beforeCommit(): a plain build blocks writes to its table while it runs, so it happens last
 * and briefly. Skips a column that already has a valid index leading with it under any name, such as one an
 * operator built by hand with CREATE INDEX CONCURRENTLY before the upgrade. Safe to run again.
 */
export class AddVersionLoadIndexes1796360795196 implements MigrationInterface {
  public async up(): Promise<void> {
    console.log(`${MIGRATION_NAME}: [START] Version load indexes: ${INDEXES.length}, deferred to before commit`);
  }

  public async beforeCommit(queryRunner: QueryRunner): Promise<void> {
    let done = 0;
    for (const { name, table, column } of INDEXES) {
      const existing: { name: string; valid: boolean }[] = await queryRunner.query(
        `SELECT i.indexrelid::regclass::text AS name, i.indisvalid AS valid
         FROM pg_index i
         JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
         WHERE i.indrelid = $1::regclass AND a.attname = $2`,
        [table, column]
      );
      const valid = existing.find((index) => index.valid);
      const invalidOwn = existing.find((index) => !index.valid && index.name === name);

      if (valid) {
        console.log(`${MIGRATION_NAME}: ${table}(${column}) already has index ${valid.name}, skipped`);
      } else if (invalidOwn) {
        // An interrupted CREATE INDEX CONCURRENTLY leaves an invalid index that IF NOT EXISTS would accept.
        console.warn(
          `${MIGRATION_NAME}: index ${name} exists but is invalid (an interrupted concurrent build); ` +
            `Postgres does not use it. Remove it and run this migration's statement for ${table}(${column}) again.`
        );
      } else {
        const [{ taken }] = await queryRunner.query(`SELECT to_regclass($1) IS NOT NULL AS taken`, [name]);
        if (taken) {
          // IF NOT EXISTS would skip the build without a word.
          console.warn(
            `${MIGRATION_NAME}: name ${name} is used by another object; ${table}(${column}) stays unindexed.`
          );
        } else {
          await queryRunner.query(`CREATE INDEX IF NOT EXISTS ${name} ON ${table} (${column})`);
        }
      }
      done += 1;
      console.log(
        `${MIGRATION_NAME}: [PROGRESS] ${done}/${INDEXES.length} (${Math.round((done / INDEXES.length) * 100)}%)`
      );
    }
    console.log(`${MIGRATION_NAME}: [SUCCESS] Version load indexes finished.`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const { name } of [...INDEXES].reverse()) {
      await queryRunner.query(`DROP INDEX IF EXISTS ${name}`);
    }
  }
}
