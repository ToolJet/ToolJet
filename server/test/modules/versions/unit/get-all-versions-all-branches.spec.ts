import { VersionService } from '@modules/versions/service';
import { AppVersionStatus, AppVersionType } from '@entities/app_version.entity';
import { App } from '@entities/app.entity';

/** @group platform */
describe('VersionService.getAllVersions across branches', () => {
  const app = { id: 'app-1', organizationId: 'org-1', type: 'front-end' } as App;
  const mainBranch = { id: 'br-main', name: 'main', isDefault: true };
  const featureA = { id: 'br-a', name: 'feature/a', isDefault: false };
  const featureB = { id: 'br-b', name: 'feature/b', isDefault: false };

  const mainDraft = {
    id: 'v-main',
    status: AppVersionStatus.DRAFT,
    versionType: AppVersionType.VERSION,
    isSynced: true,
    branchId: mainBranch.id,
    branch: mainBranch,
  };
  const draftA = {
    id: 'v-a',
    status: AppVersionStatus.DRAFT,
    versionType: AppVersionType.BRANCH,
    isSynced: true,
    branchId: featureA.id,
    branch: featureA,
  };
  const draftB = {
    id: 'v-b',
    status: AppVersionStatus.DRAFT,
    versionType: AppVersionType.BRANCH,
    isSynced: true,
    branchId: featureB.id,
    branch: featureB,
  };

  const featureC = { id: 'br-c', name: 'feature/c', isDefault: false };
  // feature/c was pulled into the workspace but this app was never opened on it: a placeholder row without content.
  const stubC = {
    id: 'v-c',
    status: AppVersionStatus.DRAFT,
    versionType: AppVersionType.BRANCH,
    isSynced: true,
    isStub: true,
    branchId: featureC.id,
    branch: featureC,
  };

  const setup = () => {
    const getVersionsInApp = jest.fn(async (_appId: string, branchId?: string) => {
      const all = [mainDraft, draftA, draftB].map((version) => ({ ...version }));
      return branchId ? all.filter((version) => version.branchId === branchId) : all;
    });
    const getStubsInApp = jest.fn(async () => [{ ...stubC }]);
    const service = Object.assign(Object.create(VersionService.prototype), {
      versionRepository: {
        getVersionsInApp,
        getStubsInApp,
        manager: { findOne: jest.fn().mockResolvedValue(mainBranch) },
      },
      gitSyncConfigsUtilService: {
        getDetails: jest.fn().mockResolvedValue({ isEnabled: true, options: { defaultBranch: mainBranch } }),
      },
    }) as VersionService;
    return { service, getVersionsInApp };
  };

  it('lists only the current branch rows by default', async () => {
    const { service } = setup();
    const { versions } = await service.getAllVersions(app, featureA.id);
    expect(versions.map((version) => version.id)).toEqual(['v-a']);
  });

  it('lists the drafts of every branch when asked, so one branch can be compared with another', async () => {
    const { service } = setup();
    const { versions } = await (service as any).getAllVersions(app, featureA.id, false, true);
    expect(versions.map((version) => version.id).sort()).toEqual(['v-a', 'v-b', 'v-c', 'v-main']);
  });

  it('lists a branch pulled but not opened yet as a placeholder named by its branch, for compare to fill', async () => {
    const { service } = setup();
    const { versions } = await (service as any).getAllVersions(app, featureA.id, false, true);
    expect(versions.find((version) => version.id === 'v-c')).toMatchObject({ isStub: true, displayName: 'feature/c' });
  });

  it('leaves placeholders out of the current branch list', async () => {
    const { service } = setup();
    const { versions } = await service.getAllVersions(app, featureA.id);
    expect(versions.some((version) => version.isStub)).toBe(false);
  });

  it('names a branch draft by its branch', async () => {
    const { service } = setup();
    const { versions } = await (service as any).getAllVersions(app, mainBranch.id, false, true);
    expect(versions.find((version) => version.id === 'v-b')?.displayName).toBe('feature/b');
  });

  it('puts the rows of the current branch first', async () => {
    const { service } = setup();
    const { versions } = await (service as any).getAllVersions(app, featureB.id, false, true);
    expect(versions).toHaveLength(4);
    expect(versions[0].id).toBe('v-b');
  });
});
