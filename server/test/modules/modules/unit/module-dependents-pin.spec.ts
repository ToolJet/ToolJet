import { classifyPin } from '@modules/modules/dependents.pin';
import { DRAFT_SENTINEL } from '@modules/versions/ref-sentinels';

/** @group platform */
describe('classifyPin', () => {
  const uuid = '3f2a9c1e-7b64-4d0e-9a55-0c1d2e3f4a5b';

  it.each([
    ['empty', '', { kind: 'unpinned', ref: null, isUuid: false }],
    ['draft sentinel', DRAFT_SENTINEL, { kind: 'draft', ref: null, isUuid: false }],
    ['version name', '2.1', { kind: 'version', ref: '2.1', isUuid: false }],
    ['legacy free text', 'v 1.0 old', { kind: 'version', ref: 'v 1.0 old', isUuid: false }],
    ['reference or legacy id', uuid, { kind: 'version', ref: uuid, isUuid: true }],
    ['upper case uuid', uuid.toUpperCase(), { kind: 'version', ref: uuid.toUpperCase(), isUuid: true }],
  ])('should classify %s', (_label, pin, expected) => {
    expect(classifyPin(pin)).toEqual(expected);
  });
});
