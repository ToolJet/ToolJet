export type ValueKind = 'text' | 'number' | 'boolean' | 'empty' | 'list' | 'object' | 'action' | 'secret' | 'other';

// What a value's kind is called on a card.
export const KIND_WORDS: Record<string, string> = {
  text: 'Text',
  number: 'Number',
  boolean: 'True or false',
  list: 'List',
  object: 'Object',
  action: 'Action',
  empty: 'Empty',
  secret: 'Secret',
  other: 'Value',
};
export type ValueDescription = { kind: ValueKind; short: string; count?: number; steppable: boolean };

export function valueAt(value: unknown, key: string | number): unknown {
  if (value == null) return undefined;
  // Reading the editor must not invoke actions or accessors on application values.
  return Object.getOwnPropertyDescriptor(Object(value), key)?.value;
}

export function describeValue(value: unknown, { secret = false }: { secret?: boolean } = {}): ValueDescription {
  if (secret) return { kind: 'secret', short: '••••', steppable: false };
  if (value == null || value === '') return { kind: 'empty', short: 'empty', steppable: false };
  if (typeof value === 'string') {
    if (value.length <= 26) return { kind: 'text', short: value, steppable: false };
    const firstCharacters: string[] = [];
    for (const character of value) {
      if (firstCharacters.length === 26) {
        return { kind: 'text', short: firstCharacters.slice(0, 25).join('') + '…', steppable: false };
      }
      firstCharacters.push(character);
    }
    return { kind: 'text', short: value, steppable: false };
  }
  if (typeof value === 'boolean' || typeof value === 'number') {
    return { kind: typeof value === 'boolean' ? 'boolean' : 'number', short: String(value), steppable: false };
  }
  if (typeof value === 'function') return { kind: 'action', short: 'Action', steppable: false };
  if (typeof value === 'object') {
    const list = Array.isArray(value);
    const count = list ? value.length : Object.keys(value).length;
    if (!count) return { kind: 'empty', short: 'empty', count: 0, steppable: false };
    const unit = list ? 'item' : 'field';
    return {
      kind: list ? 'list' : 'object',
      count,
      short: count + ' ' + unit + (count === 1 ? '' : 's'),
      steppable: true,
    };
  }
  return { kind: 'other', short: String(value), steppable: false };
}

export function previewEntries(value: unknown, limit: number): { entries: [string, unknown][]; remaining: number } {
  if (Array.isArray(value)) {
    const count = Math.min(value.length, limit);
    return {
      entries: Array.from({ length: count }, (_, index) => [String(index), valueAt(value, index)]),
      remaining: value.length - count,
    };
  }
  const keys = value && typeof value === 'object' ? Object.keys(value) : [];
  return {
    entries: keys.slice(0, limit).map((key) => [key, valueAt(value, key)]),
    remaining: Math.max(0, keys.length - limit),
  };
}
