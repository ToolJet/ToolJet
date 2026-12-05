import { Injectable } from '@nestjs/common';
import { Ability, AbilityBuilder, InferSubjects } from '@casl/ability';
import { AbilityFactory } from '@modules/app/ability-factory';
import { UserAllPermissions } from '@modules/app/types';
import { FEATURE_KEY } from '../constants';

export class StorageSubject {}

type Subjects = InferSubjects<typeof StorageSubject> | 'all';
export type FeatureAbility = Ability<[FEATURE_KEY, Subjects]>;

/** What a builder may do: read the upload rules and work with files. Admins alone connect storage and make files public. */
const BUILDER_FEATURES = [
  FEATURE_KEY.GET_SETTINGS,
  FEATURE_KEY.LIST_FILES,
  FEATURE_KEY.UPLOAD_FILE,
  FEATURE_KEY.DOWNLOAD_FILE,
  FEATURE_KEY.UPDATE_FILE,
  FEATURE_KEY.DELETE_FILES,
];

@Injectable()
export class FeatureAbilityFactory extends AbilityFactory<FEATURE_KEY, Subjects> {
  protected getSubjectType() {
    return StorageSubject;
  }

  protected defineAbilityFor(can: AbilityBuilder<FeatureAbility>['can'], permissions: UserAllPermissions): void {
    if (permissions.superAdmin || permissions.isAdmin) {
      can(Object.values(FEATURE_KEY), StorageSubject);
      return;
    }
    if (permissions.isBuilder) can(BUILDER_FEATURES, StorageSubject);
  }
}
