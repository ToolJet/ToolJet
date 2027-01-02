import { boundedAlias } from '@modules/tooljet-db/services/tooljet-db-result-alias';

describe('boundedAlias', () => {
  it('leaves a short alias unchanged', () => {
    expect(boundedAlias('orders', 'amount_sum')).toBe('orders_amount_sum');
  });

  it('shortens only the table part when over 63 bytes', () => {
    const alias = boundedAlias('t'.repeat(59), 'amount_sum');
    expect(Buffer.byteLength(alias)).toBe(63);
    expect(alias.endsWith('_amount_sum')).toBe(true);
  });

  it('keeps sum and count of one column distinct on a long table', () => {
    const table = 'a'.repeat(100);
    expect(boundedAlias(table, 'amount_sum')).not.toBe(boundedAlias(table, 'amount_count'));
  });

  it('never exceeds 63 bytes for the longest table, column and function', () => {
    const alias = boundedAlias('a'.repeat(100), `${'c'.repeat(31)}_count`);
    expect(Buffer.byteLength(alias)).toBeLessThanOrEqual(63);
    expect(alias.endsWith(`${'c'.repeat(31)}_count`)).toBe(true);
  });
});
