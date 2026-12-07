import { Injectable } from '@nestjs/common';
import { Ability, AbilityBuilder, InferSubjects } from '@casl/ability';
import { AbilityFactory } from '@modules/app/ability-factory';
import { AppCommentThread } from '@entities/app_comment_thread.entity';
import { ALL_FEATURES, FEATURE_KEY, READ_FEATURES } from '@modules/comments/constants';
import { UserAllPermissions } from '@modules/app/types';
import { MODULES } from '@modules/app/constants/modules';

type Subjects = InferSubjects<typeof AppCommentThread> | 'all';
export type CommentsAbility = Ability<[FEATURE_KEY, Subjects]>;

/** Edit access to the app grants every comment feature; view access grants reading. */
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
    const appId = request?.tj_resource_id;
    const appPermissions = userPermission?.[MODULES.APP];
    const grants = (all: boolean, appIds?: string[]) => all || (!!appId && !!appIds?.includes(appId));

    if (isAdmin || superAdmin || grants(appPermissions?.isAllEditable, appPermissions?.editableAppsId)) {
      can(ALL_FEATURES, AppCommentThread);
      return;
    }
    if (grants(appPermissions?.isAllViewable, appPermissions?.viewableAppsId)) {
      can(READ_FEATURES, AppCommentThread);
    }
  }
}
