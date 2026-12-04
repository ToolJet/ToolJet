import { prepareArguments } from '../lib/arguments';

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
