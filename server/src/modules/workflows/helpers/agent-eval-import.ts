import { parseString } from 'fast-csv';
import type { AgentEvalExpectedField } from '@entities/agent_eval_case.entity';
import { hasForbiddenSegment, isPlainObject, validateCaseInput, validateExpected } from './agent-eval-validation';

export type ImportedCase = {
  name: string;
  input: Record<string, unknown>;
  expected: Record<string, AgentEvalExpectedField>;
};
export type ImportResult = { cases: ImportedCase[]; errors: { row: number; message: string }[] };

// A plain value means "exact"; an object with a rule is kept as written.
const expandExpected = (expected: Record<string, unknown>): Record<string, AgentEvalExpectedField> =>
  Object.fromEntries(
    Object.entries(expected).map(([path, v]) => [
      path,
      isPlainObject(v) && typeof v.rule === 'string' ? (v as AgentEvalExpectedField) : { rule: 'exact', value: v },
    ])
  );

function checkCase(row: number, raw: { name?: unknown; input?: unknown; expected?: unknown }, result: ImportResult) {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (name === '' || name.length > 200)
    return void result.errors.push({ row, message: 'name must be 1 to 200 characters' });
  const inputErrors = validateCaseInput(raw.input);
  if (inputErrors.length) return void result.errors.push({ row, message: inputErrors[0] });
  const expected = isPlainObject(raw.expected) ? expandExpected(raw.expected) : raw.expected;
  const expectedErrors = validateExpected(expected);
  if (expectedErrors.length) return void result.errors.push({ row, message: expectedErrors[0] });
  result.cases.push({
    name,
    input: raw.input as Record<string, unknown>,
    expected: expected as Record<string, AgentEvalExpectedField>,
  });
}

const parseCell = (cell: string): unknown => {
  try {
    return JSON.parse(cell);
  } catch {
    return cell;
  }
};

const setPath = (target: Record<string, unknown>, path: string[], value: unknown) => {
  let node = target;
  path.slice(0, -1).forEach((key) => {
    if (!isPlainObject(node[key])) node[key] = {};
    node = node[key] as Record<string, unknown>;
  });
  node[path[path.length - 1]] = value;
};

const isBlankRow = (cells: string[]) => cells.every((cell) => cell === '');

// Blank lines are kept (ignoreEmpty would drop them) so row numbers match the lines of the file.
const readCsv = (text: string): Promise<string[][]> =>
  new Promise((resolve, reject) => {
    const rows: string[][] = [];
    parseString(text, { headers: false, ignoreEmpty: false, trim: true })
      .on('error', reject)
      .on('data', (row: string[]) => rows.push(row))
      .on('end', () => resolve(rows));
  });

export async function parseEvalImport(format: 'json' | 'csv', text: string): Promise<ImportResult> {
  const result: ImportResult = { cases: [], errors: [] };
  if (format === 'json') {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      return { cases: [], errors: [{ row: 0, message: 'The file is not valid JSON' }] };
    }
    if (!Array.isArray(data)) return { cases: [], errors: [{ row: 0, message: 'The JSON must be an array of cases' }] };
    data.forEach((raw, i) => checkCase(i + 1, isPlainObject(raw) ? raw : {}, result));
  } else {
    let rows: string[][];
    try {
      rows = await readCsv(text);
    } catch {
      return { cases: [], errors: [{ row: 0, message: 'The file is not valid CSV' }] };
    }
    // The header is the first non-blank row; data rows are numbered from the line after it, blank ones included.
    const headerIndex = rows.findIndex((cells) => !isBlankRow(cells));
    const header = headerIndex === -1 ? [] : rows[headerIndex];
    const body = headerIndex === -1 ? [] : rows.slice(headerIndex + 1);
    if (!header.includes('name')) return { cases: [], errors: [{ row: 0, message: 'The CSV needs a name column' }] };
    const forbidden = header.find(
      (column) =>
        (column.startsWith('input.') || column.startsWith('expected.')) &&
        hasForbiddenSegment(column.slice(column.indexOf('.') + 1))
    );
    if (forbidden !== undefined)
      return { cases: [], errors: [{ row: 0, message: `Column "${forbidden}" is not allowed` }] };
    body.forEach((cells, i) => {
      if (isBlankRow(cells)) return;
      const raw: { name?: unknown; input: Record<string, unknown>; expected: Record<string, unknown> } = {
        input: {},
        expected: {},
      };
      header.forEach((column, c) => {
        const cell = cells[c] ?? '';
        if (column === 'name') raw.name = cell;
        else if (cell === '') return;
        else if (column.startsWith('input.')) setPath(raw.input, column.slice(6).split('.'), parseCell(cell));
        else if (column.startsWith('expected.')) raw.expected[column.slice(9)] = parseCell(cell);
      });
      checkCase(i + 1, raw, result);
    });
  }
  return result;
}
