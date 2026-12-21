/**
 * Unit tests for GroupPermissionsUtilService.getGroupWithBuilderLevel — PAT flags only.
 *
 * Without a custom-groups license the method forces every boolean on a non-end-user group to
 * true so the UI shows builder permissions as fixed. patCreate/patRevoke follow that rule like
 * every other flag (only appPromote/appRelease are exempt); with a custom-groups license the
 * stored values are returned unchanged.
 */
import { GroupPermissionsUtilService } from '../../../../src/modules/group-permissions/util.service';
import { DEFAULT_GROUP_PERMISSIONS } from '../../../../src/modules/group-permissions/constants';

function makeService(group: Record<string, unknown>, { customGroupsEnabled }: { customGroupsEnabled: boolean }) {
  const groupPermissionsRepository = { getGroup: jest.fn().mockResolvedValue(group) } as any;
  const licenseUtilService = {
    isRestrictedPlan: jest.fn().mockResolvedValue(false),
    isPromoteAndReleaseEnabled: jest.fn().mockResolvedValue({ promote: true, release: true }),
    isFeatureEnabled: jest.fn().mockResolvedValue(customGroupsEnabled),
  } as any;
  const roleUtilService = { checkIfBuilderLevelResourcesPermissions: jest.fn().mockResolvedValue(false) } as any;
  return new GroupPermissionsUtilService(
    groupPermissionsRepository,
    null as any,
    roleUtilService,
    null as any,
    null as any,
    licenseUtilService,
    null as any,
    null as any
  );
}

const builderGroup = () => ({ name: 'builder', appCreate: false, patCreate: false, patRevoke: false });

describe('GroupPermissionsUtilService.getGroupWithBuilderLevel | PAT flags', () => {
  it('should force patCreate/patRevoke to true on the builder group when custom groups are not licensed', async () => {
    const service = makeService(builderGroup(), { customGroupsEnabled: false });

    const { group } = await service.getGroupWithBuilderLevel('g1', 'org1', {} as any);

    expect(group).toMatchObject({ appCreate: true, patCreate: true, patRevoke: true });
  });

  it('should return the stored true values unchanged when custom groups are licensed', async () => {
    const service = makeService({ ...builderGroup(), patCreate: true }, { customGroupsEnabled: true });

    const { group, isBuilderLevel } = await service.getGroupWithBuilderLevel('g1', 'org1', {} as any);

    expect(group).toMatchObject({ patCreate: true, patRevoke: false });
    expect(isBuilderLevel).toBe(true);
  });
});

describe('GroupPermissionsUtilService.getGroupWithBuilderLevel | module and workflow promote and release', () => {
  it('should report module and workflow promote and release on when the plan has no promote/release', async () => {
    const service = makeService(
      { name: 'builder', modulePromote: false, moduleRelease: false, workflowPromote: false, workflowRelease: false },
      { customGroupsEnabled: true }
    );
    (service as any).licenseUtilService.isPromoteAndReleaseEnabled.mockResolvedValue({
      promote: false,
      release: false,
    });

    const { group } = await service.getGroupWithBuilderLevel('g1', 'org1', {} as any);

    expect(group).toMatchObject({
      modulePromote: true,
      moduleRelease: true,
      workflowPromote: true,
      workflowRelease: true,
    });
  });

  it('should keep the stored workflow promote and release values when custom groups are not licensed', async () => {
    const service = makeService(
      { name: 'builder', appCreate: false, workflowPromote: false, workflowRelease: false },
      { customGroupsEnabled: false }
    );

    const { group } = await service.getGroupWithBuilderLevel('g1', 'org1', {} as any);

    expect(group).toMatchObject({ appCreate: true, workflowPromote: false, workflowRelease: false });
  });
});

describe('DEFAULT_GROUP_PERMISSIONS | workflow promote and release', () => {
  it('should turn workflow promote and release on for admin and builder and off for end users', () => {
    expect(DEFAULT_GROUP_PERMISSIONS.ADMIN).toMatchObject({ workflowPromote: true, workflowRelease: true });
    expect(DEFAULT_GROUP_PERMISSIONS.BUILDER).toMatchObject({ workflowPromote: true, workflowRelease: true });
    expect(DEFAULT_GROUP_PERMISSIONS.END_USER).toMatchObject({ workflowPromote: false, workflowRelease: false });
  });
});
