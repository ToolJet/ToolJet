// plugins/packages/kafka/__tests__/messages.test.ts
import { toStreamMessage, matchesKeyFilter } from '../lib/messages';

const raw = {
  topic: 't',
  partition: 1,
  offset: 7,
  timestamp: 1700000000000,
  key: Buffer.from('k1'),
  value: Buffer.from('{"a":1}'),
  headers: [{ trace: Buffer.from('x') }],
};

describe('toStreamMessage', () => {
  it('parses JSON values and stringifies key and headers', () => {
    expect(toStreamMessage(raw, 'json')).toEqual({
      topic: 't',
      partition: 1,
      offset: 7,
      timestamp: 1700000000000,
      key: 'k1',
      value: { a: 1 },
      headers: { trace: 'x' },
    });
  });
  it('falls back to the string when JSON does not parse, and keeps strings for string format', () => {
    expect(toStreamMessage({ ...raw, value: Buffer.from('nope') }, 'json').value).toBe('nope');
    expect(toStreamMessage(raw, 'string').value).toBe('{"a":1}');
    expect(toStreamMessage({ ...raw, value: null, key: null }, 'json')).toMatchObject({ key: null, value: null });
  });
});

describe('matchesKeyFilter', () => {
  it('passes everything without a filter and exact matches with one', () => {
    expect(matchesKeyFilter(raw, '')).toBe(true);
    expect(matchesKeyFilter(raw, 'k1')).toBe(true);
    expect(matchesKeyFilter(raw, 'k2')).toBe(false);
  });
});
