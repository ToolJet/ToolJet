import { classifyPin, resolvePins } from '@modules/modules/dependents.pin';
import type { ModuleVersionRow } from '@modules/modules/dependents.repository';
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

/** @group platform */
describe('resolvePins', () => {
  const uuid = '3f2a9c1e-7b64-4d0e-9a55-0c1d2e3f4a5b';
  const main = 'branch-main';
  const feature = 'branch-feature';
  const row = (over: Partial<ModuleVersionRow>): ModuleVersionRow => ({
    id: 'v',
    name: '2.1',
    module_reference_id: uuid,
    branch_id: main,
    version_type: 'version',
    status: 'PUBLISHED',
    is_synced: false,
    ...over,
  });

  it.each([
    ['a name', '2.1'],
    ['a reference id', uuid],
  ])('should resolve %s to the servable default-branch version, as runtime does, from a feature branch', (_l, pin) => {
    const versions = [row({ id: 'on-default' }), row({ id: 'on-feature', branch_id: feature, status: 'DRAFT' })];

    expect(resolvePins([pin], versions, null, feature, main).get(pin).key).toBe('version:on-default');
  });

  it('should serve an unsynced default-branch draft by name, as runtime does', () => {
    const versions = [
      row({ id: 'on-default', status: 'DRAFT', is_synced: false }),
      row({ id: 'on-feature', branch_id: feature, status: 'DRAFT' }),
    ];

    expect(resolvePins(['2.1'], versions, null, feature, main).get('2.1').key).toBe('version:on-default');
  });

  it('should keep the feature-branch version when the default-branch one is a synced draft runtime would not serve', () => {
    const versions = [
      row({ id: 'on-default', status: 'DRAFT', is_synced: true }),
      row({ id: 'on-feature', branch_id: feature, status: 'DRAFT' }),
    ];

    expect(resolvePins(['2.1'], versions, null, feature, main).get('2.1').key).toBe('version:on-feature');
  });

  it('should keep the feature-branch version when the default branch has none of that name', () => {
    const versions = [row({ id: 'on-feature', branch_id: feature, status: 'DRAFT' })];

    expect(resolvePins(['2.1'], versions, null, feature, main).get('2.1').key).toBe('version:on-feature');
  });
});
