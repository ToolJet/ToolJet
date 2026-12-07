/**
 * GitSyncQueryFolderEditGuard — a query-folder write is an edit of the folder's app version, so it
 * follows the query rule. No Nest app / DB.
 *
 * @group gitsync
 */
jest.mock('@helpers/database.helper', () => ({ dbTransactionWrap: jest.fn() }));

import { BadRequestException, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { dbTransactionWrap } from '@helpers/database.helper';
import { AppVersion, AppVersionStatus } from '@entities/app_version.entity';
import { DataQueryFolder } from '@entities/data_query_folder.entity';
import { DataQuery } from '@entities/data_query.entity';
import { GitSyncQueryFolderEditGuard } from '@modules/data-query-folders/guards/git-sync-query-folder-edit.guard';

const DEFAULT_BRANCH = 'branch-default';
const FEATURE_BRANCH = 'branch-feature';
const LOCKED_MESSAGE = 'This query is synced with git on the default branch. Create a feature branch to make changes.';
const SAVED_MESSAGE = 'Cannot edit a saved version. Create a new version to make changes.';

type Version = { id: string; branchId: string; status: AppVersionStatus; isSynced: boolean };
type Request = { user?: { organizationId: string }; params?: Record<string, unknown>; body?: unknown };

const lockedDraft: Version = {
  id: 'ver-locked',
  branchId: DEFAULT_BRANCH,
  status: AppVersionStatus.DRAFT,
  isSynced: true,
};
const savedVersion: Version = {
  id: 'ver-saved',
  branchId: DEFAULT_BRANCH,
  status: AppVersionStatus.PUBLISHED,
  isSynced: true,
};
const featureDraft: Version = {
  id: 'ver-feature',
  branchId: FEATURE_BRANCH,
  status: AppVersionStatus.DRAFT,
  isSynced: true,
};

describe('GitSyncQueryFolderEditGuard', () => {
  let versions: Version[];
  let folders: Record<string, string>;
  let queries: Record<string, string>;
  let gitDetails: { isEnabled: boolean; isMultiBranchingEnabled: boolean };

  const guard = () =>
    new GitSyncQueryFolderEditGuard({
      getDetails: async () => ({ ...gitDetails, options: { defaultBranch: { id: DEFAULT_BRANCH } } }),
      isGitEditLocked: async () => false,
    } as never);

  const run = (request: Request) =>
    guard().canActivate({
      switchToHttp: () => ({ getRequest: () => ({ user: { organizationId: 'org-1' }, ...request }) }),
    } as unknown as ExecutionContext);

  beforeEach(() => {
    versions = [lockedDraft, featureDraft, savedVersion];
    folders = { 'folder-locked': lockedDraft.id, 'folder-feature': featureDraft.id, 'folder-saved': savedVersion.id };
    queries = { 'query-locked': lockedDraft.id, 'query-feature': featureDraft.id, 'query-saved': savedVersion.id };
    gitDetails = { isEnabled: true, isMultiBranchingEnabled: true };

    const ownerOf =
      (rows: Record<string, string>) =>
      async ({ where }: { where: { id: string } }) =>
        rows[where.id] ? { id: where.id, appVersionId: rows[where.id] } : null;
    const manager = {
      getRepository: (entity: unknown) => ({
        findOne: entity === DataQueryFolder ? ownerOf(folders) : entity === DataQuery ? ownerOf(queries) : null,
      }),
      find: async (entity: unknown, { where }: { where: { id: { value: string[] } } }) =>
        entity === AppVersion ? versions.filter((v) => where.id.value.includes(v.id)) : [],
    };
    (dbTransactionWrap as jest.Mock).mockImplementation(async (cb: (m: unknown) => unknown) => cb(manager));
  });

  afterEach(() => jest.resetAllMocks());

  describe('on the multi-branch default branch', () => {
    it.each<[string, Request]>([
      ['create, by the appVersionId in the body', { body: { name: 'Orders', appVersionId: lockedDraft.id } }],
      ['rename or delete, by the folder in the path', { params: { id: 'folder-locked' }, body: { name: 'Renamed' } }],
      ['reorder of a folder', { body: { childId: 'folder-locked', childType: 'folder', newIndex: 0 } }],
      ['reorder of a query', { body: { childId: 'query-locked', childType: 'query', newIndex: 0 } }],
    ])('should refuse a %s with the query message', async (_, request) => {
      await expect(run(request)).rejects.toThrow(new ForbiddenException(LOCKED_MESSAGE));
    });

    it('should refuse a batch reorder when any of its children is on the locked draft', async () => {
      const request = {
        body: {
          items: [
            { childId: 'query-feature', childType: 'query', index: 0 },
            { childId: 'folder-locked', childType: 'folder', index: 1 },
          ],
        },
      };

      await expect(run(request)).rejects.toThrow(new ForbiddenException(LOCKED_MESSAGE));
    });

    it('should allow a draft that was never pushed', async () => {
      versions = [{ ...lockedDraft, isSynced: false }];

      await expect(run({ params: { id: 'folder-locked' } })).resolves.toBe(true);
    });
  });

  describe('on a saved version', () => {
    it.each<[string, Request]>([
      ['create', { body: { name: 'Orders', appVersionId: savedVersion.id } }],
      ['rename or delete', { params: { id: 'folder-saved' }, body: { name: 'Renamed' } }],
      ['reorder', { body: { childId: 'query-saved', childType: 'query', newIndex: 0 } }],
      ['batch reorder', { body: { items: [{ childId: 'folder-saved', childType: 'folder', index: 0 }] } }],
    ])('should refuse a %s as a saved-version edit', async (_, request) => {
      await expect(run(request)).rejects.toThrow(new BadRequestException(SAVED_MESSAGE));
    });

    it('should refuse it with git sync off, and on a feature branch', async () => {
      gitDetails.isEnabled = false;
      await expect(run({ params: { id: 'folder-saved' } })).rejects.toThrow(new BadRequestException(SAVED_MESSAGE));

      gitDetails.isEnabled = true;
      versions = [{ ...savedVersion, branchId: FEATURE_BRANCH }];
      await expect(run({ params: { id: 'folder-saved' } })).rejects.toThrow(new BadRequestException(SAVED_MESSAGE));
    });
  });

  it('should allow every write on a feature branch', async () => {
    await expect(run({ body: { name: 'Orders', appVersionId: featureDraft.id } })).resolves.toBe(true);
    await expect(run({ params: { id: 'folder-feature' } })).resolves.toBe(true);
    await expect(run({ body: { items: [{ childId: 'query-feature', childType: 'query', index: 0 }] } })).resolves.toBe(
      true
    );
  });

  it('should allow the default branch in a single-branch workspace, and refuse a feature branch there', async () => {
    gitDetails.isMultiBranchingEnabled = false;

    await expect(run({ params: { id: 'folder-locked' } })).resolves.toBe(true);
    await expect(run({ params: { id: 'folder-feature' } })).rejects.toThrow(ForbiddenException);
  });

  it('should allow every write when git sync is off', async () => {
    gitDetails.isEnabled = false;

    await expect(run({ params: { id: 'folder-locked' } })).resolves.toBe(true);
  });

  it('should leave a folder or version that does not exist to the route', async () => {
    await expect(run({ params: { id: 'folder-missing' } })).resolves.toBe(true);
    await expect(run({ body: { appVersionId: 'ver-missing' } })).resolves.toBe(true);
  });
});
