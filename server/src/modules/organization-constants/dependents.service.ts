import { Injectable, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { User } from '@entities/user.entity';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '@modules/apps/constants';
import { canEditInBuilder } from '@modules/apps/dashboard/actions';
import { skipAppEditingVersionHydration } from '@modules/apps/subscribers/hydration-context';
import { canEditDataSource } from '@modules/data-sources/dashboard/actions';
import { ListConstantDependentsQueryDto, ListConstantDependentsResponseDto } from './dto/v2/dependents.dto';
import { referencePrefix } from './helpers/constant-references';
import { OrganizationConstantRepository } from './repository';

const APP_TYPE_OF_DEPENDENT: Record<string, APP_TYPES> = {
  app: APP_TYPES.FRONT_END,
  module: APP_TYPES.MODULE,
  workflow: APP_TYPES.WORKFLOW,
};

const displayName = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(' ');

@Injectable()
export class ConstantDependentsService {
  constructor(
    private readonly constantRepository: OrganizationConstantRepository,
    private readonly abilityService: AbilityService
  ) {}

  // Apps, modules, workflows and data sources referencing the constant. The caller's branch (default when absent),
  // or every branch with `scope=all`, which is the scope a delete without a branch checks.
  async dependents(user: User, constantId: string, query: ListConstantDependentsQueryDto) {
    const { organizationId } = user;
    const constant = await this.constantRepository.findOne({
      where: { id: constantId, organizationId },
      select: ['id', 'constantName', 'type'],
    });
    if (!constant) throw new NotFoundException('Constant not found');
    const scope = await this.constantRepository.findUsageScope(organizationId, {
      branchId: query.branch_id,
      allBranches: query.scope === 'all',
    });
    if (!scope) throw new NotFoundException('Branch not found');

    const prefix = referencePrefix(constant.type);
    const [permissions, found] = await Promise.all([
      // Resolving permissions loads workspace apps; skip their version hydration as the dashboards do.
      skipAppEditingVersionHydration.run(true, () =>
        this.abilityService.resourceActionsPermission(user, {
          deferFolderAppPermissions: true,
          resources: [
            { resource: MODULES.APP },
            { resource: MODULES.MODULES },
            { resource: MODULES.WORKFLOWS },
            { resource: MODULES.FOLDER },
            { resource: MODULES.MODULE_FOLDER },
            { resource: MODULES.WORKFLOW_FOLDER },
            { resource: MODULES.GLOBAL_DATA_SOURCE },
          ],
          organizationId,
        })
      ),
      prefix
        ? this.constantRepository.findDependents(
            scope,
            { prefix, name: constant.constantName },
            { types: query.type ? [query.type] : undefined, search: query.search },
            query.page_size,
            (query.page - 1) * query.page_size
          )
        : { total: 0, environments: 0, unhydrated: 0, rows: [] },
    ]);

    return plainToInstance(ListConstantDependentsResponseDto, {
      resource: { id: constant.id, name: constant.constantName },
      summary: { total: found.total, environments: found.environments, unhydrated: found.unhydrated },
      items: found.rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        name: row.name,
        type: row.type,
        branch_id: row.use_branch_id,
        owner: row.owner_id ? { id: row.owner_id, name: displayName(row.owner_first_name, row.owner_last_name) } : null,
        has_access:
          row.type === 'data_source'
            ? canEditDataSource(permissions, row.id)
            : canEditInBuilder(permissions, APP_TYPE_OF_DEPENDENT[row.type], row.id, row.folder_id),
        in_released_version: row.in_released_version,
        environments: row.environments,
      })),
      page: query.page,
      page_size: query.page_size,
    });
  }
}
