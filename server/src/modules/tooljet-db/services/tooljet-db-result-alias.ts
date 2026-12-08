const POSTGRES_IDENTIFIER_MAX_BYTES = 63;

// Result keys are `<table>_<rest>`. Postgres cuts identifiers at 63 bytes, which merges keys that differ only past that point
// (e.g. sum and count of one column). Shorten the table part instead, so `rest` (column, function) always survives.
export function boundedAlias(table: string, rest: string): string {
  const full = `${table}_${rest}`;
  if (Buffer.byteLength(full) <= POSTGRES_IDENTIFIER_MAX_BYTES) return full;
  const tableLength = POSTGRES_IDENTIFIER_MAX_BYTES - 1 - rest.length;
  if (tableLength <= 0) return rest.slice(0, POSTGRES_IDENTIFIER_MAX_BYTES);
  return `${table.slice(0, tableLength)}_${rest}`;
}
