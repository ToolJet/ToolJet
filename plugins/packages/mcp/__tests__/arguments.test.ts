import { mergeArguments, prepareArguments } from '../lib/arguments';

const schema = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    amount: { type: 'number' },
    paid: { type: 'boolean' },
    filters: { type: 'object' },
    tags: { type: 'array' },
    note: { type: 'string' },
    code: { type: ['string', 'number'] },
  },
  required: ['id'],
};

describe('prepareArguments', () => {
  it('should drop empty optional arguments and keep empty required ones', () => {
    expect(prepareArguments({ id: '', note: '', amount: null, paid: undefined }, schema)).toEqual({ id: '' });
  });

  it('should turn numeric, boolean and JSON strings into their schema types', () => {
    expect(
      prepareArguments(
        { id: ' 7 ', amount: '12.5', paid: 'false', filters: '{"status":"open"}', tags: '["a","b"]' },
        schema
      )
    ).toEqual({ id: 7, amount: 12.5, paid: false, filters: { status: 'open' }, tags: ['a', 'b'] });
  });

  it('should leave values alone when they do not fit the type, are already typed, or allow strings', () => {
    expect(prepareArguments({ id: 'seven', paid: 'yes', filters: '{broken', note: '42', code: '42' }, schema)).toEqual({
      id: 'seven',
      paid: 'yes',
      filters: '{broken',
      note: '42',
      code: '42',
    });
    expect(prepareArguments({ id: 3, filters: { a: 1 } }, schema)).toEqual({ id: 3, filters: { a: 1 } });
  });

  it('should pass arguments through when there is no schema', () => {
    expect(prepareArguments({ anything: '1', empty: '' }, undefined)).toEqual({ anything: '1' });
    expect(prepareArguments(undefined, schema)).toEqual({});
  });
});

describe('mergeArguments', () => {
  it.each([
    ['sends every pinned value without model arguments', { id: '' }, undefined, { id: '' }],
    ['lets a filled pinned value win over the model', { id: 7 }, { id: 99, extra: '5' }, { id: 7, extra: '5' }],
    [
      'keeps the model value when the pinned one is empty',
      { id: '', a: null, b: undefined },
      { id: 7, a: 1, b: 2 },
      { id: 7, a: 1, b: 2 },
    ],
    ['adds a filled pinned value the model left out', { note: 'x' }, { id: 7 }, { id: 7, note: 'x' }],
    ['keeps the model values as sent', {}, { id: '7', note: '{{secrets.x}}' }, { id: '7', note: '{{secrets.x}}' }],
  ])('%s', (_label, pinned, model, expected) => {
    expect(mergeArguments(pinned, model)).toEqual(expected);
  });

  it('should not change either input', () => {
    const pinned = { id: 7 };
    const model = { id: 1 };
    mergeArguments(pinned, model);
    expect(pinned).toEqual({ id: 7 });
    expect(model).toEqual({ id: 1 });
  });
});
