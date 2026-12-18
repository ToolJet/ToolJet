/** @group platform */
import {
  decamelizeKeysExcept,
  sanitizeInput,
  validateDefaultValue,
  formatTimestamp,
  isTimestampExpression,
} from '@helpers/utils.helper';

describe('decamelizeKeysExcept', () => {
  it('should decamelize keys recursively, except the ones listed', () => {
    expect(decamelizeKeysExcept({ someKey: { nestedKey: 1 }, keepMe: { alsoNested: 2 } }, ['keepMe'])).toEqual({
      some_key: { nested_key: 1 },
      keepMe: { alsoNested: 2 },
    });
  });

  // Regression: a Date has no own enumerable properties, so the `for...in` loop used to turn any
  // Date value into `{}` - e.g. an entity's createdAt/updatedAt column reaching this function
  // through a route's response. humps' decamelizeKeys (the sibling helper this function wraps)
  // already special-cases Date for exactly this reason.
  it('should leave a Date value untouched, not turn it into {}', () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    expect(decamelizeKeysExcept({ createdAt }, [])).toEqual({ created_at: createdAt });
  });

  it('should leave a Date value untouched when nested inside an array', () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    expect(decamelizeKeysExcept([{ createdAt }], [])).toEqual([{ created_at: createdAt }]);
  });
});

describe('sanitizeInput', () => {
  it('should escape markup in a string', () => {
    expect(sanitizeInput('<b>hi</b>')).toBe('&lt;b&gt;hi&lt;/b&gt;');
  });

  // Regression: a TJDB column default is typed `string | number | boolean`. sanitize-html parses
  // text, so a boolean used to throw `this.buffers[0].slice is not a function` and the whole
  // create-table / add-column request failed with a 500.
  it('should pass a boolean through untouched instead of throwing', () => {
    expect(sanitizeInput(true)).toBe(true);
    expect(sanitizeInput(false)).toBe(false);
  });
});

describe('validateDefaultValue', () => {
  it('should turn a boolean default into the string the Match constraint compares against', () => {
    expect(validateDefaultValue(true, { data_type: 'boolean' })).toBe('true');
    expect(validateDefaultValue(false, { data_type: 'boolean' })).toBe('false');
  });

  it('should keep an existing boolean string default', () => {
    expect(validateDefaultValue('true', { data_type: 'boolean' })).toBe('true');
    expect(validateDefaultValue('false', { data_type: 'boolean' })).toBe('false');
  });

  it('should fall back to false for an empty boolean default', () => {
    expect(validateDefaultValue('', { data_type: 'boolean' })).toBe('false');
    expect(validateDefaultValue(undefined, { data_type: 'boolean' })).toBe('false');
  });

  it('should leave a non-boolean default untouched', () => {
    expect(validateDefaultValue('pending', { data_type: 'character varying' })).toBe('pending');
  });
});

describe('isTimestampExpression', () => {
  it('should recognise now() and current_timestamp, ignoring case and surrounding whitespace', () => {
    expect(isTimestampExpression('now()')).toBe(true);
    expect(isTimestampExpression('  NOW()  ')).toBe(true);
    expect(isTimestampExpression('current_timestamp')).toBe(true);
    expect(isTimestampExpression('CURRENT_TIMESTAMP')).toBe(true);
  });

  it('should reject a literal timestamp, an already-quoted expression and non-strings', () => {
    expect(isTimestampExpression('2026-01-01T00:00:00Z')).toBe(false);
    expect(isTimestampExpression("'now()'")).toBe(false);
    expect(isTimestampExpression(undefined)).toBe(false);
    expect(isTimestampExpression(42)).toBe(false);
  });
});

describe('formatTimestamp', () => {
  // Regression: quoting now() produced DEFAULT 'now()', which Postgres evaluates once at DDL time
  // and stores as a constant - every row then got the table's creation instant.
  it('should leave now() unquoted so Postgres evaluates it per row', () => {
    expect(formatTimestamp('now()', { data_type: 'timestamp with time zone' })).toBe('now()');
    expect(formatTimestamp('CURRENT_TIMESTAMP', { data_type: 'timestamp with time zone' })).toBe('CURRENT_TIMESTAMP');
  });

  it('should quote a literal timestamp', () => {
    expect(formatTimestamp('2026-01-01T00:00:00Z', { data_type: 'timestamp with time zone' })).toBe(
      "'2026-01-01T00:00:00Z'"
    );
  });

  it('should leave a non-timestamp default untouched', () => {
    expect(formatTimestamp('now()', { data_type: 'character varying' })).toBe('now()');
  });
});
