import { VersionUtilService } from '@modules/versions/util.service';
import { resolveAllModuleViewersForVersion } from '@modules/versions/module-ref.util';
import { AppVersionStatus } from '@entities/app_version.entity';

jest.mock('@modules/versions/module-ref.util', () => ({
  ...jest.requireActual('@modules/versions/module-ref.util'),
  resolveAllModuleViewersForVersion: jest.fn(),
}));

const mockedResolve = resolveAllModuleViewersForVersion as jest.Mock;

const STAGING_PRIORITY = 2;

// A module the app embeds, as the pin resolver reports it. Defaults to a saved version still in development.
const viewer = (overrides: Record<string, unknown> = {}, resolvedOverrides: Record<string, unknown> = {}) => ({
  componentId: 'c-1',
  moduleAppCoRel: 'co-1',
  moduleAppId: 'm-1',
  moduleName: 'invoice-module',
  pinnedValue: 'v1',
  matchKind: 'pin-hit',
  resolved: {
    rowId: 'mv-1',
    versionName: 'v1',
    status: AppVersionStatus.PUBLISHED,
    versionType: 'version',
    branchId: null,
    moduleReferenceId: null,
    currentEnvironmentId: 'env-dev',
    envPriority: 1,
    moduleCurrentVersionId: null,
    ...resolvedOverrides,
  },
  ...overrides,
});

// Promoting an app promotes the modules it embeds with it; the dialog lists them before anything moves, and a
// module that cannot be promoted as it stands (not saved, not pinned) blocks the promote instead of being changed.
describe('VersionUtilService.findModulesToPromoteWithApp', () => {
  const build = () => {
    const service = Object.create(VersionUtilService.prototype) as any;
    service.gitSyncConfigsUtilService = { getDetails: jest.fn().mockResolvedValue({ options: {} }) };
    return service;
  };
  const run = (viewers: unknown[]) => {
    mockedResolve.mockReset().mockResolvedValue(viewers);
    return build().findModulesToPromoteWithApp('v-app', STAGING_PRIORITY, 'org-1', {});
  };

  it('lists a saved module version that is behind the target for promotion with the app', async () => {
    await expect(run([viewer()])).resolves.toEqual({
      promotable: [
        { appId: 'm-1', name: 'invoice-module', versionId: 'mv-1', versionName: 'v1', currentEnvironmentId: 'env-dev' },
      ],
      blocked: [],
    });
  });

  it('lists a module used by several components once', async () => {
    const { promotable } = await run([viewer(), viewer({ componentId: 'c-2' })]);
    expect(promotable).toHaveLength(1);
  });

  it('leaves a module already in the target environment alone', async () => {
    await expect(run([viewer({}, { envPriority: STAGING_PRIORITY })])).resolves.toEqual({
      promotable: [],
      blocked: [],
    });
  });

  it('blocks a module whose pinned version is still a draft, without saving it', async () => {
    const { promotable, blocked } = await run([viewer({}, { status: AppVersionStatus.DRAFT })]);
    expect(promotable).toEqual([]);
    expect(blocked).toEqual([
      { name: 'invoice-module', reason: 'Module "invoice-module" version "v1" is not saved. Save it first.' },
    ]);
  });

  it.each([
    ['no-row', 'Module "invoice-module" has no saved version. Save the module first.'],
    ['orphan-fallback', 'Module "invoice-module" pin is invalid. Pin a saved version.'],
    ['unpinned-fallback', 'Module "invoice-module" has active draft pinned. Pin a saved version.'],
  ])('blocks a module whose pin resolves as %s', async (matchKind, reason) => {
    const { promotable, blocked } = await run([viewer({ matchKind })]);
    expect(promotable).toEqual([]);
    expect(blocked).toEqual([{ name: 'invoice-module', reason }]);
  });
});
