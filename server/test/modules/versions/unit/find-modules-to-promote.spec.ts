import { VersionUtilService } from '@modules/versions/util.service';
import { resolveAllModuleViewersForVersion } from '@modules/versions/module-ref.util';
import { AppVersionStatus } from '@entities/app_version.entity';
import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

jest.mock('@modules/versions/module-ref.util', () => ({
  ...jest.requireActual('@modules/versions/module-ref.util'),
  resolveAllModuleViewersForVersion: jest.fn(),
}));

const mockedResolve = resolveAllModuleViewersForVersion as jest.Mock;

const STAGING_PRIORITY = 2;

type ModulePromotionService = Pick<VersionUtilService, 'findModulesToPromoteWithApp'> & {
  gitSyncConfigsUtilService: { getDetails: jest.Mock };
  checkWorkflowsPromotableToEnvironment: jest.Mock;
};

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

describe('VersionUtilService.findModulesToPromoteWithApp', () => {
  const checkWorkflows = jest.fn();
  beforeEach(() => checkWorkflows.mockReset().mockResolvedValue(undefined));

  const build = () => {
    const service = Object.create(VersionUtilService.prototype) as unknown as ModulePromotionService;
    service.gitSyncConfigsUtilService = { getDetails: jest.fn().mockResolvedValue({ options: {} }) };
    service.checkWorkflowsPromotableToEnvironment = checkWorkflows;
    return service;
  };
  const run = (viewers: unknown[]) => {
    mockedResolve.mockReset().mockResolvedValue(viewers);
    return build().findModulesToPromoteWithApp('v-app', 'staging', STAGING_PRIORITY, 'org-1', {} as EntityManager);
  };

  it('lists a saved module version that is behind the target for promotion with the app', async () => {
    await expect(run([viewer()])).resolves.toEqual({
      promotable: [{ appId: 'm-1', name: 'invoice-module', versionId: 'mv-1', versionName: 'v1' }],
      blocked: [],
    });
  });

  it('lists a module used by several components once', async () => {
    const { promotable } = await run([viewer(), viewer({ componentId: 'c-2' })]);
    expect(promotable).toHaveLength(1);
  });

  it('lists a module pinned at two versions once per version', async () => {
    const { promotable } = await run([viewer(), viewer({ componentId: 'c-2' }, { rowId: 'mv-2', versionName: 'v2' })]);
    expect(promotable.map((m) => m.versionId)).toEqual(['mv-1', 'mv-2']);
  });

  it('blocks a module whose workflow pin is not in the target environment yet', async () => {
    const details = 'Workflow "sync" version "v1" not promoted to staging yet.';
    checkWorkflows.mockRejectedValue(
      new BadRequestException({ message: { error: `Promote blocked - ${details}`, details } })
    );
    const { promotable, blocked } = await run([viewer()]);
    expect(promotable).toEqual([]);
    expect(blocked).toEqual([{ name: 'invoice-module', reason: details }]);
    expect(checkWorkflows).toHaveBeenCalledWith('mv-1', 'staging', STAGING_PRIORITY, 'org-1', {});
  });

  it('fails the lookup when the workflow check fails for another reason', async () => {
    checkWorkflows.mockRejectedValue(new Error('db down'));
    await expect(run([viewer()])).rejects.toThrow('db down');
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
