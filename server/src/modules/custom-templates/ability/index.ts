import { InferSubjects, Ability, AbilityBuilder } from '@casl/ability';
import { Injectable } from '@nestjs/common';
import { AbilityFactory } from '@modules/app/ability-factory';
import { UserAllPermissions } from '@modules/app/types';
import { App } from '@entities/app.entity';
import { FEATURE_KEY } from '../constants';

type Subjects = InferSubjects<typeof App> | 'all';
export type FeatureAbility = Ability<[FEATURE_KEY, Subjects]>;

/**
 * Coarse gate only: anyone who can create apps may browse and save templates. Which template a user may change
 * (creator, workspace admin, super admin) and whether they can edit the source app is decided in the service,
 * because it depends on the target rows.
 */
@Injectable()
export class FeatureAbilityFactory extends AbilityFactory<FEATURE_KEY, Subjects> {
  protected getSubjectType() {
    return App;
  }

  protected defineAbilityFor(can: AbilityBuilder<FeatureAbility>['can'], UserAllPermissions: UserAllPermissions): void {
    const { superAdmin, isAdmin, isBuilder, userPermission } = UserAllPermissions;
    const canBuild = isAdmin || superAdmin || isBuilder || !!userPermission?.appCreate;

    if (canBuild) {
      can(
        [
          FEATURE_KEY.LIST_CUSTOM_TEMPLATES,
          FEATURE_KEY.CREATE_CUSTOM_TEMPLATE,
          FEATURE_KEY.UPDATE_CUSTOM_TEMPLATE,
          FEATURE_KEY.DELETE_CUSTOM_TEMPLATE,
          FEATURE_KEY.LIST_CUSTOM_TEMPLATE_PLUGINS,
          // Edit access to the target app is checked in the service
          FEATURE_KEY.GET_TEMPLATE_APPLY_MODE,
          FEATURE_KEY.APPLY_TEMPLATE_TO_APP,
        ],
        App
      );
    }

    // Same rule as creating an app from a built-in template
    if (isAdmin || superAdmin || userPermission?.appCreate) {
      can([FEATURE_KEY.CREATE_APP_FROM_CUSTOM_TEMPLATE, FEATURE_KEY.GET_CUSTOM_TEMPLATE_DEFAULT_NAME], App);
    }
  }
}
