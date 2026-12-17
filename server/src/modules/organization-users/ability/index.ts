import { Injectable } from '@nestjs/common';
import { Ability, AbilityBuilder, InferSubjects } from '@casl/ability';
import { AbilityFactory } from '@modules/app/ability-factory';
import { UserAllPermissions } from '@modules/app/types';
import { OrganizationUser } from '@entities/organization_user.entity';
import { AuditableRequest } from '@modules/audit-logs/events/types';
import { FEATURE_KEY } from '../constants';

type Subjects = InferSubjects<typeof OrganizationUser> | 'all';
export type FeatureAbility = Ability<[FEATURE_KEY, Subjects]>;

const WORKSPACE_USER_READ_KEYS = [
  FEATURE_KEY.VIEW_ALL_USERS,
  FEATURE_KEY.LIST_WORKSPACE_USERS_V2,
  FEATURE_KEY.GET_WORKSPACE_USER_V2,
  FEATURE_KEY.LIST_WORKSPACE_USER_GROUPS_V2,
];

// A leaked token must not become a lasting login to someone else's account; the shared secret may still set it.
const patSetsPassword = (request: AuditableRequest | undefined): boolean =>
  request?.tj_auth === 'pat' && (request.body as { password?: unknown } | undefined)?.password !== undefined;

@Injectable()
export class FeatureAbilityFactory extends AbilityFactory<FEATURE_KEY, Subjects> {
  // Specifies the type of resource this factory is concerned with
  protected getSubjectType() {
    return OrganizationUser; // Correctly setting the subject type as OrganizationUser
  }

  // Defines permissions based on the user's roles and other conditions
  protected defineAbilityFor(
    can: AbilityBuilder<FeatureAbility>['can'],
    userPermissions: UserAllPermissions,
    _extractedMetadata?: { moduleName: string; features: string[] },
    request?: AuditableRequest
  ): void {
    const { superAdmin, isAdmin } = userPermissions;

    if (superAdmin) {
      // Super admins can perform all actions on organization users
      can(FEATURE_KEY.SUGGEST_USERS, OrganizationUser);
      can([FEATURE_KEY.USER_INVITE, FEATURE_KEY.CREATE_WORKSPACE_USER_V2], OrganizationUser);
      can([FEATURE_KEY.USER_BULK_UPLOAD, FEATURE_KEY.BULK_CREATE_WORKSPACE_USERS_V2], OrganizationUser);
      can([FEATURE_KEY.USER_ARCHIVE, FEATURE_KEY.ARCHIVE_WORKSPACE_USER_V2], OrganizationUser);
      can([FEATURE_KEY.USER_ARCHIVE_ALL, FEATURE_KEY.ARCHIVE_USER_V2], OrganizationUser);
      can([FEATURE_KEY.USER_UNARCHIVE_ALL, FEATURE_KEY.UNARCHIVE_USER_V2], OrganizationUser);
      if (!patSetsPassword(request)) can(FEATURE_KEY.UPDATE_USER_V2, OrganizationUser);
      can(
        [FEATURE_KEY.USER_UPDATE, FEATURE_KEY.UPDATE_WORKSPACE_USER_V2, FEATURE_KEY.BULK_UPDATE_WORKSPACE_USERS_V2],
        OrganizationUser
      );
      can([FEATURE_KEY.USER_UNARCHIVE, FEATURE_KEY.UNARCHIVE_WORKSPACE_USER_V2], OrganizationUser);
      can(WORKSPACE_USER_READ_KEYS, OrganizationUser);
    }

    if (isAdmin) {
      // Admins can perform these actions on users within their organization
      can(FEATURE_KEY.SUGGEST_USERS, OrganizationUser);
      can([FEATURE_KEY.USER_INVITE, FEATURE_KEY.CREATE_WORKSPACE_USER_V2], OrganizationUser);
      can([FEATURE_KEY.USER_BULK_UPLOAD, FEATURE_KEY.BULK_CREATE_WORKSPACE_USERS_V2], OrganizationUser);
      can([FEATURE_KEY.USER_ARCHIVE, FEATURE_KEY.ARCHIVE_WORKSPACE_USER_V2], OrganizationUser);
      can(
        [FEATURE_KEY.USER_UPDATE, FEATURE_KEY.UPDATE_WORKSPACE_USER_V2, FEATURE_KEY.BULK_UPDATE_WORKSPACE_USERS_V2],
        OrganizationUser
      );
      can([FEATURE_KEY.USER_UNARCHIVE, FEATURE_KEY.UNARCHIVE_WORKSPACE_USER_V2], OrganizationUser);
      can(WORKSPACE_USER_READ_KEYS, OrganizationUser);
    }

    // Regular users can only view other users in the same organization
    // can(FEATURE_KEY.VIEW_ALL_USERS, OrganizationUser);
  }
}
