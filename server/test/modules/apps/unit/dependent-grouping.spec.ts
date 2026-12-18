import { groupDependentsByApp } from '@modules/apps/dashboard/dependent-grouping';

/** @group platform */
describe('groupDependentsByApp', () => {
  const use = (id: string, branchId: string, pin: string, released = false) => ({
    row: { id, use_branch_id: branchId, pin, in_released_version: released },
  });

  it('should retain one row per app in input order, preferring the default branch and lowest pin', () => {
    const first = use('app-b', 'a-feature', 'v1', true);
    const preferred = use('app-b', 'default', 'v2');
    const other = use('app-a', 'z-feature', 'v1');
    const lowest = use('app-a', 'b-feature', 'v3');

    expect(
      groupDependentsByApp([first, other, use('app-b', 'default', 'v3'), preferred, lowest], 'default', () => true)
    ).toEqual([
      { shown: preferred, branchId: 'default', released: true },
      { shown: lowest, branchId: 'b-feature', released: false },
    ]);
  });

  it('should select and aggregate released state from matching uses only', () => {
    const matching = use('app-a', 'feature', 'v2');
    const released = use('app-a', 'default', 'v1', true);
    const excluded = use('app-b', 'default', 'v1');
    const matchingReleased = use('app-c', 'default', 'v2', true);

    expect(
      groupDependentsByApp(
        [released, excluded, matching, matchingReleased],
        'default',
        (entry) => entry.row.pin === 'v2'
      )
    ).toEqual([
      { shown: matching, branchId: 'feature', released: false },
      { shown: matchingReleased, branchId: 'default', released: true },
    ]);
  });
});
