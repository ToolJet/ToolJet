import type { AgentEvalExpectedField } from '@entities/agent_eval_case.entity';

export const EVAL_MAX_CASES = 100;
export const EVAL_MAX_JSON_BYTES = 204_800;
export const EVAL_RUBRIC_MAX = 2000;
export const EVAL_FIELD_PATH = /^[A-Za-z_$][\w$]*(\.([A-Za-z_$][\w$]*|\d+))*$/;
const RULES: AgentEvalExpectedField['rule'][] = ['exact', 'number', 'contains', 'oneOf', 'ignore', 'judge'];

export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

// Segments that would reach Object.prototype when used as keys on a plain object.
export const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

export const hasForbiddenSegment = (path: string): boolean =>
  path.split('.').some((segment) => FORBIDDEN_PATH_SEGMENTS.has(segment));

export const jsonBytes = (value: unknown): number => Buffer.byteLength(JSON.stringify(value ?? null), 'utf8');

// Dotted path of the first key, at any depth, that would reach Object.prototype once the input is copied or merged.
function forbiddenKeyPath(root: Record<string, unknown>): string | null {
  const stack: { value: unknown; path: string }[] = [{ value: root, path: '' }];
  while (stack.length > 0) {
    const { value, path } = stack.pop();
    if (value === null || typeof value !== 'object') continue;
    for (const key of Object.keys(value)) {
      const keyPath = path ? `${path}.${key}` : key;
      if (FORBIDDEN_PATH_SEGMENTS.has(key)) return keyPath;
      stack.push({ value: (value as Record<string, unknown>)[key], path: keyPath });
    }
  }
  return null;
}

export function validateCaseInput(input: unknown): string[] {
  if (!isPlainObject(input) || jsonBytes(input) > EVAL_MAX_JSON_BYTES)
    return ['input must be an object of at most 200 KB'];
  const forbidden = forbiddenKeyPath(input);
  return forbidden === null ? [] : [`input: "${forbidden}" is not allowed`];
}

function validateField(path: string, field: unknown): string | null {
  const rule = isPlainObject(field) ? field.rule : undefined;
  if (!RULES.includes(rule as AgentEvalExpectedField['rule'])) {
    return `expected.${path}: rule must be one of exact, number, contains, oneOf, ignore, judge`;
  }
  const f = field as AgentEvalExpectedField;
  if (f.rule === 'number' && (typeof f.value !== 'number' || !Number.isFinite(f.value))) {
    return `expected.${path}: number rule needs a numeric value`;
  }
  if (f.tolerance !== undefined && (typeof f.tolerance !== 'number' || !(f.tolerance >= 0))) {
    return `expected.${path}: tolerance must be a number of 0 or more`;
  }
  if (f.rule === 'oneOf' && (!Array.isArray(f.values) || f.values.length === 0)) {
    return `expected.${path}: oneOf rule needs a non-empty values list`;
  }
  if (
    f.rule === 'judge' &&
    (typeof f.rubric !== 'string' || f.rubric.trim() === '' || f.rubric.length > EVAL_RUBRIC_MAX)
  ) {
    return `expected.${path}: judge rule needs a rubric of 1 to 2000 characters`;
  }
  return null;
}

export function validateExpected(expected: unknown): string[] {
  if (!isPlainObject(expected)) return ['expected must be an object'];
  const errors: string[] = [];
  for (const [path, field] of Object.entries(expected)) {
    if (hasForbiddenSegment(path) || !EVAL_FIELD_PATH.test(path)) {
      errors.push(`expected: "${path}" is not a field path`);
      continue;
    }
    const message = validateField(path, field);
    if (message) errors.push(message);
  }
  if (jsonBytes(expected) > EVAL_MAX_JSON_BYTES) errors.push('expected must be at most 200 KB');
  return errors;
}

export function validateToolSettings(tools: unknown, label: 'tools' | 'stubs'): string[] {
  if (tools === null || tools === undefined) return [];
  if (!isPlainObject(tools)) return [`${label} must be an object`];
  const errors: string[] = [];
  for (const [nodeId, setting] of Object.entries(tools)) {
    const s = isPlainObject(setting) ? setting : {};
    if (label === 'tools' && s.mode !== 'stub' && s.mode !== 'real')
      errors.push(`${label}.${nodeId}: mode must be stub or real`);
    if (s.result !== undefined && jsonBytes(s.result) > EVAL_MAX_JSON_BYTES)
      errors.push(`${label}.${nodeId}: result is larger than 200 KB`);
  }
  // Checked only once every entry passes, so one oversized result isn't reported twice.
  if (errors.length === 0 && jsonBytes(tools) > EVAL_MAX_JSON_BYTES)
    errors.push(`${label} must be at most 200 KB in total`);
  return errors;
}
