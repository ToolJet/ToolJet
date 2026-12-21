import { UnprocessableEntityException } from '@nestjs/common';
import {
  GROUP_ENVIRONMENTS_V2,
  GranularPermissionV2Dto,
  GranularPermissionV2ResponseDto,
  GranularTypeV2,
  GroupEnvironmentV2,
} from '../dto/v2';
import { ResourceType } from '../constants';

/** The permission flags one entry stands for, filled in with their defaults. */
export type GranularFlagsV2 =
  | { type: ResourceType.APP; canEdit: boolean; hideFromDashboard: boolean; environments: GroupEnvironmentV2[] }
  | { type: ResourceType.WORKFLOWS; canBuild: boolean }
  | { type: ResourceType.DATA_SOURCE; canConfigure: boolean };

export type GranularUpsertV2 =
  | { kind: 'create'; type: GranularTypeV2; applyToAll: boolean; flags: GranularFlagsV2; resources: string[] }
  // `flags` is set when the entry's permissions change (an applyToAll entry replaced in place).
  | { kind: 'update'; id: string; type: GranularTypeV2; flags: GranularFlagsV2 | null; resourcesToAdd: string[] };

const sortedEnvironments = (environments: GroupEnvironmentV2[] | undefined): GroupEnvironmentV2[] =>
  GROUP_ENVIRONMENTS_V2.filter((environment) => (environments ?? GROUP_ENVIRONMENTS_V2).includes(environment));

/** Only what the dashboard stores for the type; workflow and data source access isn't limited by environment. */
export const toGranularFlagsV2 = (
  type: GranularTypeV2,
  permissions: GranularPermissionV2Dto['permissions'] | GranularPermissionV2ResponseDto['permissions']
): GranularFlagsV2 => {
  switch (type) {
    case ResourceType.APP:
      return {
        type,
        canEdit: !!permissions?.canEdit,
        hideFromDashboard: !!permissions?.hideFromDashboard,
        environments: sortedEnvironments(permissions?.environments),
      };
    case ResourceType.WORKFLOWS:
      return { type, canBuild: !!permissions?.canBuild };
    case ResourceType.DATA_SOURCE:
      return { type, canConfigure: !!permissions?.canConfigure };
  }
};

// Two entries merge when their permissions match; environments compare as a set (already sorted).
const combinationKey = (flags: GranularFlagsV2): string => JSON.stringify(flags);

/**
 * How a request's granular entries land on a group's existing ones (spec: Workspace Groups, PATCH business rules):
 * an entry whose type and permission combination match an existing one adds its resources there; an applyToAll
 * entry replaces that type's applyToAll entry in place; anything else is a new entry. Entries of one request that
 * share a combination merge before they are applied.
 */
export const planGranularUpsertsV2 = (
  existing: GranularPermissionV2ResponseDto[],
  incoming: GranularPermissionV2Dto[]
): GranularUpsertV2[] => {
  const applyToAllTypes = new Set<GranularTypeV2>();
  for (const entry of incoming.filter(({ applyToAll }) => applyToAll)) {
    if (applyToAllTypes.has(entry.type)) {
      throw new UnprocessableEntityException(`Only one applyToAll entry is allowed per type (${entry.type})`);
    }
    applyToAllTypes.add(entry.type);
  }

  const plan: GranularUpsertV2[] = [];
  const pending = new Map<string, GranularUpsertV2>();
  for (const entry of incoming) {
    const flags = toGranularFlagsV2(entry.type, entry.permissions);
    if (entry.applyToAll) {
      const current = existing.find(({ type, applyToAll }) => type === entry.type && applyToAll);
      plan.push(
        current
          ? { kind: 'update', id: current.id, type: entry.type, flags, resourcesToAdd: [] }
          : { kind: 'create', type: entry.type, applyToAll: true, flags, resources: [] }
      );
      continue;
    }

    const key = combinationKey(flags);
    const match = existing.find(
      (candidate) =>
        candidate.type === entry.type &&
        !candidate.applyToAll &&
        combinationKey(toGranularFlagsV2(candidate.type, candidate.permissions)) === key
    );
    const owned = new Set(match?.resources ?? []);
    const step =
      pending.get(key) ??
      (match
        ? { kind: 'update' as const, id: match.id, type: entry.type, flags: null, resourcesToAdd: [] }
        : { kind: 'create' as const, type: entry.type, applyToAll: false, flags, resources: [] });
    if (!pending.has(key)) {
      pending.set(key, step);
      plan.push(step);
    }
    const additions = step.kind === 'update' ? step.resourcesToAdd : step.resources;
    for (const resource of entry.resources ?? []) {
      if (!owned.has(resource) && !additions.includes(resource)) additions.push(resource);
    }
  }
  // An existing entry that already holds every resource needs no write.
  return plan.filter((step) => step.kind === 'create' || step.flags || step.resourcesToAdd.length);
};

const environmentFlags = (environments: string[]) => ({
  canAccessDevelopment: environments.includes('development'),
  canAccessStaging: environments.includes('staging'),
  canAccessProduction: environments.includes('production'),
  canAccessReleased: environments.includes('release'),
});

/** The dashboard's `actions` for a permission combination. */
export const toDashboardActionsV2 = (flags: GranularFlagsV2) => {
  switch (flags.type) {
    case ResourceType.APP:
      return {
        canEdit: flags.canEdit,
        canView: !flags.canEdit,
        hideFromDashboard: flags.hideFromDashboard,
        ...environmentFlags(flags.environments),
      };
    case ResourceType.WORKFLOWS:
      return { canEdit: flags.canBuild, canView: !flags.canBuild };
    case ResourceType.DATA_SOURCE:
      return { canConfigure: flags.canConfigure, canUse: !flags.canConfigure };
  }
};

export const toResourceItemsV2 = (type: ResourceType, ids: string[]) =>
  type === ResourceType.DATA_SOURCE ? ids.map((dataSourceId) => ({ dataSourceId })) : ids.map((appId) => ({ appId }));

export const toCreateResourcePermissionObjectV2 = (flags: GranularFlagsV2, resources: string[]) => {
  const resourcesToAdd = toResourceItemsV2(flags.type, resources);
  return flags.type === ResourceType.DATA_SOURCE
    ? { action: toDashboardActionsV2(flags), resourcesToAdd }
    : { ...toDashboardActionsV2(flags), resourcesToAdd };
};
