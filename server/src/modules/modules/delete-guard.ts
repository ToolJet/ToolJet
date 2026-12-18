import { EntityManager } from 'typeorm';
import { App } from '@entities/app.entity';
import { AppVersion } from '@entities/app_version.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { APP_TYPES } from '@modules/apps/constants';
import { resolvePins, versionRefs } from './dependents.pin';
import { findModuleUses, findModuleVersionsForPins, ModuleUseRow } from './dependents.repository';

// The delete guards read the dependents lookup, so a delete refuses exactly when GET /modules/:id/dependents lists
// someone in the same scope.

async function findDefaultBranchId(manager: EntityManager, organizationId: string): Promise<string | null> {
  const branch = await manager.findOne(WorkspaceBranch, { where: { organizationId, isDefault: true }, select: ['id'] });
  return branch?.id ?? null;
}

function findUses(
  manager: EntityManager,
  module: App,
  branchId: string,
  defaultBranchId: string,
  allBranches: boolean
) {
  return findModuleUses(manager, {
    moduleId: module.id,
    coRelationId: module.co_relation_id,
    organizationId: module.organizationId,
    branchId,
    defaultBranchId,
    allBranches,
    checkReleased: false,
    types: [APP_TYPES.FRONT_END, APP_TYPES.MODULE],
  });
}

const NAME_LIMIT = 5;

// The first five consumer names, then `and N more` for the rest, so a refusal message stays short.
export function capNames(names: string[]): string[] {
  return names.length > NAME_LIMIT ? [...names.slice(0, NAME_LIMIT), `and ${names.length - NAME_LIMIT} more`] : names;
}

// One name per consumer app.
function appNames(rows: ModuleUseRow[]): string[] {
  const names = new Map(rows.map((r) => [r.id, r.name ?? 'Unnamed app']));
  return [...names.values()];
}

// Apps and modules embedding the module within what the delete removes: the rows of `branchId` (on the default branch
// also consumers that fall back to it), or every branch of the workspace when `branchId` is absent.
export async function findModuleConsumerNames(manager: EntityManager, module: App, branchId?: string) {
  const defaultBranchId = await findDefaultBranchId(manager, module.organizationId);
  return appNames(await findUses(manager, module, branchId ?? defaultBranchId, defaultBranchId, !branchId));
}

// Apps and modules whose stored pin resolves to the version; draft and unpinned embeds never do. A default-branch
// version is checked on every branch, as runtime serves it to pinned consumers on any branch; a version of another
// branch only on that branch.
export async function findModuleVersionConsumerNames(manager: EntityManager, module: App, version: AppVersion) {
  const defaultBranchId = await findDefaultBranchId(manager, module.organizationId);
  const onDefault = !version.branchId || version.branchId === defaultBranchId;
  const branchId = onDefault ? defaultBranchId : version.branchId;
  const rows = await findUses(manager, module, branchId, defaultBranchId, onDefault);
  const pins = [...new Set(rows.map((r) => r.pin))];
  const versions = await findModuleVersionsForPins(manager, module.id, versionRefs(pins));
  const resolved = resolvePins(pins, versions, module.currentVersionId, branchId, defaultBranchId);
  return appNames(rows.filter((r) => resolved.get(r.pin).key === `version:${version.id}`));
}
