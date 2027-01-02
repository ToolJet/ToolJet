import { BadRequestException } from '@nestjs/common';
import { QueryRunner, TableColumn, TableForeignKey } from 'typeorm';

/**
 * Validation of column names, types, defaults and foreign keys, run on the final values just before
 * they become a table definition, whichever way they arrived (request, import, replay).
 */

export class InvalidColumnDefinitionException extends BadRequestException {}

// Looser than the create-column rule on purpose: imported and SQL-created columns may use other characters.
export function isValidColumnName(name: unknown): boolean {
  return typeof name === 'string' && name.length > 0 && !/["\0]/.test(name) && Buffer.byteLength(name) <= 63;
}

const TYPE_NAMES = [
  'smallint|integer|bigint|int|int2|int4|int8|smallserial|serial|bigserial',
  'real|double precision|float4|float8|numeric|decimal|money',
  'boolean|bool|character varying|varchar|character|char|bpchar|text|name|bytea',
  'date|interval|timestamptz|timetz|uuid|jsonb|json|xml|inet|cidr|macaddr|bit varying|bit',
].join('|');
const TYPE =
  `(?:(?:time|timestamp)(?:\\(\\d+\\))?(?: (?:with|without) time zone)?|` +
  `(?:${TYPE_NAMES})(?:\\(\\d+(?:, ?\\d+)?\\))?)(?:\\[\\])*`;
const TYPE_PATTERN = new RegExp(`^${TYPE}$`, 'i');

// Each alternative inside a quoted literal consumes exactly one kind of character, so matching stays linear.
const DEFAULT_VALUES = [
  `'(?:[^'\\0]|'')*'`,
  `E'(?:[^'\\\\\\0]|''|\\\\[^\\0])*'`,
  `[+-]?(?:(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?|0[box][0-9a-f]+)`,
  `true|false|null`,
  `(?:now|gen_random_uuid|uuid_generate_v4)\\(\\)`,
  `(?:current_timestamp|current_time|localtimestamp|localtime)(?:\\(\\d\\))?|current_date`,
];

const CASTS = `(?:\\s*::\\s*${TYPE})*`;
// The current time in a named zone, in both forms Postgres prints, and a flat list of the values above.
const NOW = '(?:now\\(\\)|current_timestamp)';
const ZONE = `'[\\w/+:-]+'(?:::text)?`;
const ELEMENT = `(?:${DEFAULT_VALUES.join('|')})${CASTS}`;
const EXPRESSIONS = [
  `timezone\\(${ZONE}, ${NOW}\\)`,
  `${NOW} at time zone ${ZONE}`,
  `array\\[(?:${ELEMENT}(?:, ?${ELEMENT})*)?\\]`,
];

const MAX_DEFAULT_LENGTH = 1_000_000;

function isValidDefault(value: unknown, schema: string): boolean {
  if (value === undefined || value === null || value === '') return true;
  if (typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'string' || value.length > MAX_DEFAULT_LENGTH) return false;

  // Only the quoted schema, in its own case: Postgres also reads an unquoted name here, which replay doesn't retarget.
  if (/^\s*\(?\s*nextval/i.test(value) && !value.includes(`('"${schema}".`)) return false;
  const sequence = `nextval\\('"${schema}"\\.(?:"(?:[^"'\\0]|'')+"|[a-z_]\\w*)'(?:::regclass)?\\)`;
  const values = [...DEFAULT_VALUES, ...EXPRESSIONS, sequence].join('|');
  // Postgres prints some values wrapped in one pair of parentheses, such as (0)::bigint.
  const wrapped = `\\(\\s*(?:${values})${CASTS}\\s*\\)`;
  return new RegExp(`^\\s*(?:${values}|${wrapped})${CASTS}\\s*$`, 'i').test(value);
}

/**
 * Checks the column, constraint and index names a table already has, before a change to it.
 */
export async function assertExistingNames(queryRunner: QueryRunner, schema: string, tableName: string): Promise<void> {
  const [found] = await queryRunner.query(
    `WITH target AS (
       SELECT t.oid FROM pg_class t JOIN pg_namespace n ON n.oid = t.relnamespace
       WHERE n.nspname = $1 AND t.relname = $2
     )
     SELECT name FROM (
       SELECT a.attname::text AS name FROM pg_attribute a JOIN target ON a.attrelid = target.oid
       WHERE a.attnum > 0 AND NOT a.attisdropped
       UNION ALL
       SELECT c.conname::text FROM pg_constraint c JOIN target ON c.conrelid = target.oid
       UNION ALL
       SELECT i.relname::text FROM pg_index x
       JOIN target ON x.indrelid = target.oid
       JOIN pg_class i ON i.oid = x.indexrelid
     ) names
     WHERE strpos(name, '"') > 0
     LIMIT 1`,
    [schema, tableName]
  );
  if (found) {
    throw new InvalidColumnDefinitionException(
      `The name "${found.name}" in this table contains a double quote. Rename it with a SQL migration, then try again`
    );
  }
}

export function assertColumnName(name: unknown): void {
  if (!isValidColumnName(name)) {
    throw new InvalidColumnDefinitionException(
      `Invalid column name "${name}": it must be 1 to 63 bytes long and cannot contain double quotes`
    );
  }
}

export function assertColumnDefinition(column: Pick<TableColumn, 'name' | 'type' | 'default'>, schema: string): void {
  assertColumnName(column.name);
  if (typeof column.type !== 'string' || !TYPE_PATTERN.test(column.type)) {
    throw new InvalidColumnDefinitionException(`Invalid data type for column "${column.name}"`);
  }
  if (!isValidDefault(column.default, schema)) {
    throw new InvalidColumnDefinitionException(
      `Invalid default value for column "${column.name}". Write a quote inside a text value as two quotes`
    );
  }
}

const FOREIGN_KEY_ACTIONS = ['RESTRICT', 'NO ACTION', 'CASCADE', 'SET NULL', 'SET DEFAULT'];

export function assertForeignKeyDefinition(foreignKey: TableForeignKey): void {
  const { columnNames, referencedColumnNames, onDelete, onUpdate } = foreignKey;
  for (const names of [columnNames, referencedColumnNames]) {
    if (!Array.isArray(names)) {
      throw new InvalidColumnDefinitionException('Foreign key column names must be a list');
    }
    names.forEach(assertColumnName);
  }
  for (const action of [onDelete, onUpdate]) {
    if (action && !FOREIGN_KEY_ACTIONS.includes(String(action).toUpperCase())) {
      throw new InvalidColumnDefinitionException(
        `Invalid foreign key action on column "${columnNames.join(', ')}": use ${FOREIGN_KEY_ACTIONS.join(', ')}`
      );
    }
  }
}
