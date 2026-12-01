import { JsonSchema } from './types';

type PropertySchema = { type?: string | string[] };

const isEmpty = (value: unknown): boolean => value === undefined || value === null || value === '';

const typesOf = (schema: PropertySchema | undefined): string[] => {
  if (!schema || schema.type === undefined) return [];
  return Array.isArray(schema.type) ? schema.type : [schema.type];
};

// The query editor stores what the builder typed; `{{ }}` values are already resolved and typed.
function coerce(value: unknown, schema: PropertySchema | undefined): unknown {
  if (typeof value !== 'string') return value;
  const types = typesOf(schema);
  if (types.length === 0 || types.includes('string')) return value;
  const trimmed = value.trim();
  if ((types.includes('number') || types.includes('integer')) && trimmed !== '' && !Number.isNaN(Number(trimmed))) {
    return Number(trimmed);
  }
  if (types.includes('boolean') && (trimmed === 'true' || trimmed === 'false')) return trimmed === 'true';
  if ((types.includes('object') || types.includes('array')) && /^[[{]/.test(trimmed)) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return value;
    }
  }
  return value;
}

export function prepareArguments(
  args: Record<string, unknown> | undefined,
  inputSchema: JsonSchema | undefined
): Record<string, unknown> {
  const properties = (inputSchema?.properties ?? {}) as Record<string, PropertySchema>;
  const required = new Set(Array.isArray(inputSchema?.required) ? (inputSchema.required as string[]) : []);
  const prepared: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(args ?? {})) {
    if (isEmpty(value) && !required.has(name)) continue;
    prepared[name] = coerce(value, properties[name]);
  }
  return prepared;
}

// Pinned values (the builder's, already resolved) win over the model's, but only when filled: an empty pinned
// value never blanks what the model sent. Without model arguments (a plain app query) everything prepared is sent.
export function mergeArguments(
  pinned: Record<string, unknown>,
  model?: Record<string, unknown>
): Record<string, unknown> {
  if (!model) return pinned;
  const args = { ...model };
  for (const [name, value] of Object.entries(pinned)) if (!isEmpty(value)) args[name] = value;
  return args;
}
