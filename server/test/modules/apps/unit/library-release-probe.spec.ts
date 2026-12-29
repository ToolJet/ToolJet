import { BadRequestException } from '@nestjs/common';
import { AppsUtilService } from '@modules/apps/util.service';

// Release, promote and auto-deploy run the library pin SQL only for a version that has library queries.
describe('AppsUtilService library gates probe first', () => {
  const stalePin = {
    consumerQueryName: 'q',
    libraryQueryName: 'lib',
    pinnedVersion: 'v1',
    pinnedVersionId: 'a',
    releasedVersion: 'v2',
    releasedVersionId: 'b',
    status: 'saved',
    pinnedEnvironment: { name: 'development', priority: 1 },
  };

  const build = (probeRows: unknown[]) => {
    const manager = { query: jest.fn().mockResolvedValue(probeRows) };
    const service: any = Object.create(AppsUtilService.prototype);
    service.getLibraryPinsForAppVersion = jest.fn().mockResolvedValue([stalePin]);
    return { manager, service };
  };

  it('release runs one probe and no pin SQL for a version without library queries', async () => {
    const { manager, service } = build([]);
    await expect(service.checkLibraryQueriesReleasedInApp('v', 'org', manager)).resolves.toBeUndefined();
    expect(manager.query).toHaveBeenCalledTimes(1);
    expect(manager.query.mock.calls.every(([sql]) => !String(sql).includes('::jsonb'))).toBe(true);
    expect(service.getLibraryPinsForAppVersion).not.toHaveBeenCalled();
  });

  it('promote runs one probe and no pin SQL for a version without library queries', async () => {
    const { manager, service } = build([]);
    await expect(
      service.checkLibraryQueriesPromotableToEnvironment('v', 'production', 3, 'org', manager)
    ).resolves.toBeUndefined();
    expect(manager.query).toHaveBeenCalledTimes(1);
    expect(service.getLibraryPinsForAppVersion).not.toHaveBeenCalled();
  });

  it('release blocks an unreleased pin when the probe hits', async () => {
    const { manager, service } = build([{ '?column?': 1 }]);
    const err: any = await service.checkLibraryQueriesReleasedInApp('v', 'org', manager).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getResponse().message.details).toMatch(/released version is v2/);
  });

  it('the combined check probes once, fetches pins once and returns both outcomes', async () => {
    const { manager, service } = build([{ '?column?': 1 }]);
    const out = await service.getLibraryReleaseAndPromoteBlocks('v', 'org', 'production', 3, manager);
    expect(out.releaseBlock?.details).toMatch(/released version is v2/);
    expect(out.promoteBlock?.details).toMatch(/not promoted to production/);
    expect(manager.query).toHaveBeenCalledTimes(1);
    expect(service.getLibraryPinsForAppVersion).toHaveBeenCalledTimes(1);
  });

  it('the combined check returns no blocks and skips the pin SQL without library queries', async () => {
    const { manager, service } = build([]);
    await expect(service.getLibraryReleaseAndPromoteBlocks('v', 'org', 'production', 3, manager)).resolves.toEqual({
      releaseBlock: null,
      promoteBlock: null,
    });
    expect(service.getLibraryPinsForAppVersion).not.toHaveBeenCalled();
  });
});
