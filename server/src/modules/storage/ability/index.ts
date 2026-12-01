import { Injectable } from '@nestjs/common';
import { Ability, AbilityBuilder, InferSubjects } from '@casl/ability';
import { AbilityFactory } from '@modules/app/ability-factory';
import { UserAllPermissions } from '@modules/app/types';
import { FEATURE_KEY } from '../constants';

/** The CASL subject for the workspace's built-in file storage. */
export class StorageSubject {}

type Subjects = InferSubjects<typeof StorageSubject> | 'all';
export type FeatureAbility = Ability<[FEATURE_KEY, Subjects]>;

/** What a builder may do: read settings, list, and work with files. Making a file public is checked in the service. */
const BUILDER_FEATURES = [
  FEATURE_KEY.GET_SETTINGS,
  FEATURE_KEY.LIST_BUCKETS,
  FEATURE_KEY.LIST_OBJECTS,
  FEATURE_KEY.UPLOAD_OBJECT,
  FEATURE_KEY.DOWNLOAD_OBJECT,
  FEATURE_KEY.UPDATE_OBJECT,
  FEATURE_KEY.DELETE_OBJECT,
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
