import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { dbTransactionWrap } from '@helpers/database.helper';
import { AppVersion } from '@entities/app_version.entity';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import {
  assertGitSyncEditAllowedForOrg,
  assertVersionEditable,
} from '@modules/git-sync-configs/guards/git-sync-edit-guard';
import { resolveQueryFolderVersionIds } from '../resolve-version-ids';

/**
 * Query folders belong to an app version's query panel, so a folder create, rename, reorder or
 * delete is an edit of that version. Applies the same git-sync rule as query edits
 * (GitSyncQueryEditGuard), with the same messages: a saved (published/released) version is
 * read-only whatever the git state, a git-synced draft on the multi-branch default branch is
 * read-only, and feature-branch edits are refused when branching is off.
 */
@Injectable()
export class GitSyncQueryFolderEditGuard implements CanActivate {
  constructor(protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const organizationId = request.user?.organizationId;
    if (!organizationId) return true;

    const versions = await dbTransactionWrap(async (manager: EntityManager) => {
      const versionIds = await resolveQueryFolderVersionIds(manager, request);
      if (!versionIds.length) return [];
      return manager.find(AppVersion, {
        where: { id: In(versionIds) },
        select: ['id', 'branchId', 'status', 'isSynced'],
      });
    });

    for (const version of versions) {
      assertVersionEditable(version.status);
      await assertGitSyncEditAllowedForOrg(
        this.gitSyncConfigsUtilService,
        organizationId,
        { branchId: version.branchId, status: version.status, isSynced: version.isSynced },
        'query'
      );
    }
    return true;
  }
}
