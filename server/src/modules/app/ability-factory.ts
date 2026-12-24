import { User } from 'src/entities/user.entity';
import { AbilityBuilder, Ability, AbilityClass, ExtractSubjectType, Normalize } from '@casl/ability';
import { Injectable } from '@nestjs/common';
import { ResourceDetails, UserAllPermissions } from './types';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { UserPermissions } from '@modules/ability/types';

// Ids of the apps a request body asks for, or null when the body is malformed. Shared by every
// ability that gates per-app actions: an id-less entry must not drop out and leave [].every() true.
export function requestedAppIds(bodyApp: unknown): string[] | null {
  if (bodyApp === undefined || bodyApp === null) return [];
  if (!Array.isArray(bodyApp)) return null;
  const ids = bodyApp.map((app: { id?: string } | null) => app?.id).filter((id): id is string => !!id);
  return ids.length === bodyApp.length ? ids : null;
}

@Injectable()
export abstract class AbilityFactory<TActions extends string, TSubject> {
  constructor(protected abilityService: AbilityService) {}

  protected abstract getSubjectType(): new (...args: any[]) => TSubject;

  async createAbility(
    user: User,
    extractedMetadata: { moduleName: string; features: string[] },
    resource?: ResourceDetails[],
    request?: any
  ) {
    const { can, build } = new AbilityBuilder<Ability<[TActions, TSubject | 'all']>>(
      Ability as AbilityClass<Ability<[TActions, TSubject | 'all']>>
    );

    const resourceArray = resource?.map((resource) => {
      return { resource: resource.resourceType };
    });

    const userPermission: UserPermissions =
      request?.tj_user_permissions ||
      (await this.abilityService.resourceActionsPermission(user, {
        organizationId: user.organizationId || user.defaultOrganizationId,
        ...(resource?.length
          ? {
              resources: resourceArray,
            }
          : {}),
      }));
    if (request) {
      request.tj_user_permissions = userPermission;
    }

    const superAdmin = userPermission?.isSuperAdmin || false;
    const isAdmin = userPermission?.isAdmin || false;
    const isBuilder = userPermission?.isBuilder || false;
    const isEndUser = userPermission?.isEndUser || false;

    await this.defineAbilityFor(
      can,
      { userPermission, superAdmin, isAdmin, isBuilder, isEndUser, user, resource },
      extractedMetadata,
      request
    );

    return build({
      detectSubjectType: (item) => item.constructor as ExtractSubjectType<Normalize<[TActions, TSubject | 'all']>[1]>,
    });
  }

  protected abstract defineAbilityFor(
    can: AbilityBuilder<Ability<[TActions, TSubject | 'all']>>['can'],
    UserAllPermissions: UserAllPermissions,
    extractedMetadata: { moduleName: string; features: string[] },
    request?: any
  ): void | Promise<void>;
}
