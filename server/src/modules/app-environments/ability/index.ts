import { Injectable } from '@nestjs/common';
import { Ability, AbilityBuilder, InferSubjects } from '@casl/ability';
import { AbilityFactory } from '@modules/app/ability-factory';
import { UserAllPermissions } from '@modules/app/types';
import { FEATURE_KEY } from '../constants';
import { AppEnvironment } from '@entities/app_environments.entity';
import { getTooljetEdition } from '@helpers/utils.helper';
import { TOOLJET_EDITIONS } from '@modules/app/constants';

type Subjects = InferSubjects<typeof AppEnvironment> | 'all';
export type AppEnvironmentAbility = Ability<[FEATURE_KEY, Subjects]>;

@Injectable()
export class FeatureAbilityFactory extends AbilityFactory<FEATURE_KEY, Subjects> {
  protected getSubjectType() {
    return AppEnvironment;
  }

  protected defineAbilityFor(
    can: AbilityBuilder<AppEnvironmentAbility>['can'],
    userPermissions: UserAllPermissions
  ): void {
    const { superAdmin, isAdmin, isBuilder, userPermission } = userPermissions;

    can([FEATURE_KEY.GET_DEFAULT], AppEnvironment);

    const isCloud = getTooljetEdition() === TOOLJET_EDITIONS.Cloud;
    if (superAdmin || (isCloud && isAdmin)) {
      can([FEATURE_KEY.GET_SETUP, FEATURE_KEY.UPDATE_SETUP], AppEnvironment);
    }

    if (isAdmin || superAdmin || isBuilder) {
      can(
        [
          FEATURE_KEY.INIT,
          FEATURE_KEY.POST_ACTION,
          FEATURE_KEY.GET_ALL,
          FEATURE_KEY.GET_VERSIONS_BY_ENVIRONMENT,
          FEATURE_KEY.GET_BY_ID,
          FEATURE_KEY.CREATE,
          FEATURE_KEY.UPDATE,
          FEATURE_KEY.DELETE,
        ],
        AppEnvironment
      );
    } else {
      // For app-environments, since this endpoint is not app-specific,
      // we need to check if the user has general permissions to view environments
      // End users and builders should be able to access environment information
      const canAccessEnvironments = userPermission?.isEndUser || userPermission?.isBuilder;

      if (canAccessEnvironments) {
        can(
          [
            FEATURE_KEY.INIT,
            FEATURE_KEY.POST_ACTION,
            FEATURE_KEY.GET_ALL,
            FEATURE_KEY.GET_BY_ID,
            FEATURE_KEY.GET_VERSIONS_BY_ENVIRONMENT,
          ],
          AppEnvironment
        );
      }
    }
  }
}
