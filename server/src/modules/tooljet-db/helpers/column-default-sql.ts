import { BadRequestException } from '@nestjs/common';
import { TJDB } from '../types';

// TypeORM pastes TableColumn.default verbatim into `DEFAULT <expr>` of CREATE/ALTER TABLE, so a column
// default is SQL, not data: everything that reaches TypeORM comes from here - an escaped literal, a checked
// number or boolean, or one of the few expressions below.
//
// Callers hand values over in three shapes, and all of them must keep producing the same DDL:
// raw strings (dashboard DTO, varchar), strings the DTO transforms already wrapped in quotes
// (timestamp, jsonb), and unquoted values from an export (view_table strips casts and quotes).

const NUMBER_LITERAL = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;
const TIMESTAMP_EXPRESSION = /^\s*(now\(\)|current_timestamp)\s*$/i;
// A serial column's own default as Postgres reports it - kept so a re-sent integer column round-trips.
const SEQUENCE_DEFAULT = /^nextval\('[A-Za-z0-9_."]+'(::regclass)?\)$/;
const QUOTED_LITERAL = /^'([\s\S]*)'$/;

const reject = (dataType: string, value: unknown): never => {
  throw new BadRequestException(`Invalid default value ${JSON.stringify(value)} for a ${dataType} column`);
};

const quoteLiteral = (text: string) => `'${text.replace(/'/g, "''")}'`;

// Undo the DTO transforms' quoting: drop one pair of outer quotes and un-double the inner ones, so
// quoteLiteral re-escapes the original text exactly once.
const unquote = (text: string) => {
  const match = QUOTED_LITERAL.exec(text);
  return match ? match[1].replace(/''/g, "'") : text;
};

const jsonLiteral = (value: unknown, dataType: string) => {
  if (typeof value !== 'string') return quoteLiteral(JSON.stringify(value));
  try {
    return quoteLiteral(JSON.stringify(JSON.parse(unquote(value))));
  } catch {
    return reject(dataType, value);
  }
};

/** The SQL for a column's DEFAULT clause, or undefined for no default. Throws 400 on anything unsafe. */
export function columnDefaultToSql(dataType: string, value: unknown): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;

  switch (dataType) {
    case TJDB.serial:
      return undefined;

    case TJDB.character_varying:
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
        return reject(dataType, value);
      }
      return quoteLiteral(String(value));

    case TJDB.integer:
    case TJDB.bigint:
    case TJDB.double_precision:
      if (typeof value === 'number') return Number.isFinite(value) ? String(value) : reject(dataType, value);
      if (typeof value === 'string') {
        const text = value.trim();
        if (NUMBER_LITERAL.test(text)) return text;
        if (dataType === TJDB.integer && SEQUENCE_DEFAULT.test(text)) return text;
      }
      return reject(dataType, value);

    case TJDB.boolean: {
      const text = String(value).trim().toLowerCase();
      return text === 'true' || text === 'false' ? text : reject(dataType, value);
    }

    case TJDB.timestampz:
      if (typeof value !== 'string') return reject(dataType, value);
      if (TIMESTAMP_EXPRESSION.test(value)) return value;
      return quoteLiteral(unquote(value));

    case TJDB.jsonb:
      return jsonLiteral(value, dataType);

    default:
      return reject(dataType, value);
  }
}
