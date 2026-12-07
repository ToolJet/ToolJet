import { Injectable } from '@nestjs/common';
import { Ability, AbilityBuilder, InferSubjects } from '@casl/ability';
import { AbilityFactory } from '@modules/app/ability-factory';
import { AppCommentThread } from '@entities/app_comment_thread.entity';
import { ALL_FEATURES, FEATURE_KEY, READ_FEATURES } from '@modules/comments/constants';
import { UserAllPermissions } from '@modules/app/types';
import { UserAppsPermissions } from '@modules/ability/types';
import { MODULES } from '@modules/app/constants/modules';

type Subjects = InferSubjects<typeof AppCommentThread> | 'all';
export type CommentsAbility = Ability<[FEATURE_KEY, Subjects]>;

/** Edit access to the app lets a user comment; view access lets them read threads. */
export function commentAccess(
  isAdmin: boolean,
  appPermissions: UserAppsPermissions | undefined,
  appId: string | undefined
): 'write' | 'read' | 'none' {
  const grants = (all: boolean, appIds?: string[]) => all || (!!appId && !!appIds?.includes(appId));
  if (isAdmin || grants(appPermissions?.isAllEditable, appPermissions?.editableAppsId)) return 'write';
  if (grants(appPermissions?.isAllViewable, appPermissions?.viewableAppsId)) return 'read';
  return 'none';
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
    if (access === 'read') can(READ_FEATURES, AppCommentThread);
  }
}
