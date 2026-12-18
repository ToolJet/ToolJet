'use strict';

const { isEmpty, sanitizeSortPairs, sanitizeSearchParams } = require('../lib/utils.helper');

describe('isEmpty', () => {
  it('treats missing and blank values as empty', () => {
    expect(isEmpty(undefined)).toBe(true);
    expect(isEmpty(null)).toBe(true);
    expect(isEmpty('')).toBe(true);
    expect(isEmpty('   ')).toBe(true);
    expect(isEmpty({})).toBe(true);
    expect(isEmpty([])).toBe(true);
  });

  it('does not treat numbers or numeric strings as empty', () => {
    expect(isEmpty(0)).toBe(false);
    expect(isEmpty(42)).toBe(false);
    expect(isEmpty('0')).toBe(false);
    expect(isEmpty('1234567890')).toBe(false);
    expect(isEmpty('12.5')).toBe(false);
  });

  it('does not treat non-numeric strings as empty', () => {
    expect(isEmpty('client-id')).toBe(false);
  });
});

describe('sanitizeSortPairs', () => {
  it('keeps pairs whose values are numeric', () => {
    expect(
      sanitizeSortPairs([
        ['2024', 'asc'],
        ['', 'desc'],
      ])
    ).toEqual([['2024', 'asc']]);
  });
});

describe('sanitizeSearchParams', () => {
  it('keeps params whose key and value are both numeric', () => {
    expect(
      sanitizeSearchParams(
        {},
        {
          url_params: [
            ['1', '2'],
            ['', ''],
          ],
        },
        false
      )
    ).toEqual([['1', '2']]);
  });
});
