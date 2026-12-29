import { Injectable } from '@nestjs/common';
import { Ability, AbilityBuilder, InferSubjects } from '@casl/ability';
import { AbilityFactory } from '@modules/app/ability-factory';
import { AppCommentThread } from '@entities/app_comment_thread.entity';
import { ALL_FEATURES, FEATURE_KEY } from '@modules/comments/constants';
import { UserAllPermissions } from '@modules/app/types';
import { UserAppsPermissions } from '@modules/ability/types';
import { MODULES } from '@modules/app/constants/modules';

type Subjects = InferSubjects<typeof AppCommentThread> | 'all';
export type CommentsAbility = Ability<[FEATURE_KEY, Subjects]>;

/** Only people who can edit the app use its comments; view-only users (end users) have no access. */
export function commentAccess(
  isAdmin: boolean,
  appPermissions: UserAppsPermissions | undefined,
  appId: string | undefined
): 'write' | 'none' {
  const canEdit = appPermissions?.isAllEditable || (!!appId && !!appPermissions?.editableAppsId?.includes(appId));
  return isAdmin || canEdit ? 'write' : 'none';
}

@Injectable()
export class FeatureAbilityFactory extends AbilityFactory<FEATURE_KEY, Subjects> {
  protected getSubjectType() {
    return AppCommentThread;
  }

  protected defineAbilityFor(
    can: AbilityBuilder<CommentsAbility>['can'],
    { superAdmin, isAdmin, userPermission }: UserAllPermissions,
    _extractedMetadata: { moduleName: string; features: string[] },
    request?: { tj_resource_id?: string }
  ): void {
    const access = commentAccess(isAdmin || superAdmin, userPermission?.[MODULES.APP], request?.tj_resource_id);
    if (access === 'write') can(ALL_FEATURES, AppCommentThread);
  }
}
