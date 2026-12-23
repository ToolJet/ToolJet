import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { DataSource } from 'typeorm';
import { App } from '@entities/app.entity';
import { User } from '@entities/user.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import type { AbilityService } from '@modules/ability/interfaces/IService';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '@modules/apps/constants';
import { canEditInBuilder } from '@modules/apps/dashboard/actions';
import { skipAppEditingVersionHydration } from '@modules/apps/subscribers/hydration-context';
import type { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { PinKind } from './dependents.pin';
import { countUnhydratedConsumers, findModuleName, findModuleDependents } from './dependents.repository';
import {
  ListModuleDependentsQueryDto,
  ListModuleDependentsResponseDto,
  ModuleDependentType,
} from './dto/dependents.dto';

const APP_TYPE_BY_DEPENDENT: Record<ModuleDependentType, APP_TYPES> = {
  app: APP_TYPES.FRONT_END,
  module: APP_TYPES.MODULE,
};
const DEPENDENT_BY_APP_TYPE: Record<string, ModuleDependentType> = {
  [APP_TYPES.FRONT_END]: 'app',
  [APP_TYPES.MODULE]: 'module',
};

const displayName = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(' ');

export class ModulesDependentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly abilityService: AbilityService,
    private readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService
  ) {}

  // Apps and modules embedding the module. The caller's branch (default when absent), or every branch with
  // `scope=all`, which is the scope a delete without a branch checks.
  async dependents(user: User, moduleId: string, query: ListModuleDependentsQueryDto) {
    const { organizationId } = user;
    const manager = this.dataSource.manager;
    if (query.branch_id) {
      const branch = await manager.findOne(WorkspaceBranch, {
        where: { id: query.branch_id, organizationId },
        select: ['id'],
      });
      if (!branch) throw new NotFoundException('Branch not found');
    }
    // The route guard also accepts a slug or an app that is not a module; only a module of this workspace is served.
    const module = await manager.findOne(App, {
      where: { id: moduleId, organizationId, type: APP_TYPES.MODULE },
      select: ['id', 'name', 'co_relation_id', 'currentVersionId'],
    });
    if (!module) throw new NotFoundException('Module not found');

    const defaultBranchId = (await this.gitSyncConfigsUtilService.getDetails(organizationId)).options.defaultBranch.id;
    const branchId = query.branch_id ?? defaultBranchId;
    const allBranches = !query.branch_id && query.scope === 'all';
    const scopeParams = {
      moduleId: module.id,
      coRelationId: module.co_relation_id,
      organizationId,
      branchId,
      defaultBranchId,
      allBranches,
      checkReleased: allBranches || branchId === defaultBranchId,
    };
    const permissions = await skipAppEditingVersionHydration.run(true, () =>
      this.abilityService.resourceActionsPermission(user, {
        deferFolderAppPermissions: true,
        resources: [
          { resource: MODULES.APP },
          { resource: MODULES.MODULES },
          { resource: MODULES.WORKFLOWS },
          { resource: MODULES.FOLDER },
          { resource: MODULES.MODULE_FOLDER },
          { resource: MODULES.WORKFLOW_FOLDER },
        ],
        organizationId,
      })
    );

    const [found, unhydrated] = await Promise.all([
      module.co_relation_id
        ? findModuleDependents(manager, {
            ...scopeParams,
            types: (query.type ? [query.type] : (['app', 'module'] as ModuleDependentType[])).map(
              (t) => APP_TYPE_BY_DEPENDENT[t]
            ),
            search: query.search,
            version: query.version,
            currentVersionId: module.currentVersionId,
            page: query.page,
            page_size: query.page_size,
          })
        : Promise.resolve({ items: [], total: 0, options: [] }),
      countUnhydratedConsumers(manager, scopeParams),
    ]);
    const versionOptions = found.options
      .map((option) => ({
        name: option.version_name,
        reference_id: option.reference_id,
        released: option.released,
        count: option.count,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) || a.count - b.count);
    return plainToInstance(ListModuleDependentsResponseDto, {
      resource: { id: module.id, name: module.name ?? (await findModuleName(manager, module.id)) },
      summary: { total: found.total, versions: versionOptions.length, unhydrated },
      version_options: versionOptions,
      items: found.items.map((row) => {
        return {
          id: row.id,
          slug: row.slug,
          name: row.name,
          type: DEPENDENT_BY_APP_TYPE[row.type],
          branch_id: row.use_branch_id,
          owner: row.owner_id
            ? { id: row.owner_id, name: displayName(row.owner_first_name, row.owner_last_name) }
            : null,
          has_access: canEditInBuilder(permissions, row.type as APP_TYPES, row.id, row.folder_id),
          in_released_version: row.in_released_version,
          uses_version: { kind: row.version_kind as PinKind, name: row.version_name },
        };
      }),
      page: query.page,
      page_size: query.page_size,
    });
  }
}
