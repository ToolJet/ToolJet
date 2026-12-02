/** @group platform */
import { exportAppIdsFromBody } from 'src/modules/modules/ability/guard';

describe('Modules FeatureAbilityGuard | exportAppIdsFromBody', () => {
  it('should return the ids of an export body (list of apps)', () => {
    expect(exportAppIdsFromBody({ app: [{ id: 'm1' }, { id: 'm2' }] })).toEqual(['m1', 'm2']);
  });

  it('should skip list entries without a string id', () => {
    expect(exportAppIdsFromBody({ app: [{ id: 'm1' }, {}, null, { id: 5 }, { id: '' }] })).toEqual(['m1']);
  });

  it('should return no ids for an update body (single app object)', () => {
    expect(exportAppIdsFromBody({ app: { name: 'renamed-module' } })).toEqual([]);
  });

  it('should return no ids when the body has no app', () => {
    expect(exportAppIdsFromBody({})).toEqual([]);
    expect(exportAppIdsFromBody(undefined)).toEqual([]);
  });
});
