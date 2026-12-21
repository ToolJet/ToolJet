/** @group platform */
import { UnprocessableEntityException } from '@nestjs/common';
import { ResourceType } from '@modules/group-permissions/constants';
import { GranularPermissionV2Dto, GranularPermissionV2ResponseDto } from '@modules/group-permissions/dto/v2';
import { planGranularUpsertsV2 } from '@modules/group-permissions/helpers/v2-granular';

const existingApp = (overrides: Partial<GranularPermissionV2ResponseDto> = {}) =>
  ({
    id: 'gp-app',
    type: ResourceType.APP,
    applyToAll: false,
    resources: ['a1'],
    permissions: { canEdit: true, hideFromDashboard: false, environments: ['development', 'staging'] },
    ...overrides,
  }) as GranularPermissionV2ResponseDto;

const entry = (overrides: Partial<GranularPermissionV2Dto>) =>
  ({ type: ResourceType.APP, applyToAll: false, resources: [], ...overrides }) as GranularPermissionV2Dto;

describe('Workspace Groups v2 | granular permission upsert plan', () => {
  it('should add resources to the entry with the same combination, environments compared as a set', () => {
    const plan = planGranularUpsertsV2(
      [existingApp()],
      [entry({ resources: ['a1', 'a2'], permissions: { canEdit: true, environments: ['staging', 'development'] } })]
    );
    expect(plan).toEqual([
      { kind: 'update', id: 'gp-app', type: ResourceType.APP, flags: null, resourcesToAdd: ['a2'] },
    ]);
  });

  it('should create one entry per new combination, merging entries of the request that share one', () => {
    const plan = planGranularUpsertsV2(
      [existingApp()],
      [
        entry({ resources: ['a3'], permissions: { canEdit: false } }),
        entry({ resources: ['a4', 'a3'], permissions: { canEdit: false } }),
      ]
    );
    expect(plan).toEqual([expect.objectContaining({ kind: 'create', applyToAll: false, resources: ['a3', 'a4'] })]);
  });

  it('should replace the applyToAll entry of a type in place, or create one', () => {
    const plan = planGranularUpsertsV2(
      [existingApp({ id: 'gp-all', applyToAll: true, resources: [] })],
      [
        entry({ applyToAll: true, permissions: { canEdit: false } }),
        entry({ type: ResourceType.DATA_SOURCE, applyToAll: true, permissions: { canConfigure: true } }),
      ]
    );
    expect(plan).toEqual([
      expect.objectContaining({ kind: 'update', id: 'gp-all', flags: expect.objectContaining({ canEdit: false }) }),
      expect.objectContaining({ kind: 'create', type: ResourceType.DATA_SOURCE, applyToAll: true }),
    ]);
  });

  it('should plan nothing when every resource is already granted', () => {
    expect(
      planGranularUpsertsV2([existingApp()], [entry({ resources: ['a1'], permissions: existingApp().permissions })])
    ).toEqual([]);
  });

  it('should refuse two applyToAll entries of one type in one request', () => {
    expect(() =>
      planGranularUpsertsV2(
        [],
        [entry({ applyToAll: true }), entry({ applyToAll: true, permissions: { canEdit: true } })]
      )
    ).toThrow(UnprocessableEntityException);
  });
});
