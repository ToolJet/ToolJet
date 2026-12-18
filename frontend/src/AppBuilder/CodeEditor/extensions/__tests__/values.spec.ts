/** @jest-environment node */
import { describeValue } from '../values';

test.each(['', null, undefined, [], {}])('labels an empty value as empty', (value) => {
  expect(describeValue(value)).toMatchObject({ kind: 'empty', short: 'empty', steppable: false });
});

test('describes values by type, limits text and masks secrets', () => {
  expect(describeValue(Array.from({ length: 240 }))).toMatchObject({ kind: 'list', count: 240, short: '240 items' });
  expect(describeValue({ a: 1, b: 2 })).toMatchObject({ kind: 'object', count: 2, short: '2 fields' });
  expect(describeValue('a'.repeat(60)).short).toBe('a'.repeat(25) + '…');
  expect(describeValue(() => 1).kind).toBe('action');
  expect(describeValue('private', { secret: true })).toMatchObject({ kind: 'secret', short: '••••', steppable: false });
});
