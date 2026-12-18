import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectEntityManager } from '@nestjs/typeorm';
import { plainToInstance } from 'class-transformer';
import { EntityManager } from 'typeorm';
import { InternalTable } from '@entities/internal_table.entity';
import { User } from '@entities/user.entity';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '@modules/apps/constants';
import { canEditInBuilder } from '@modules/apps/dashboard/actions';
import { skipAppEditingVersionHydration } from '@modules/apps/subscribers/hydration-context';
import { countTableUses, findTableDependents, findTableUsageScope } from './dependents';
import { ListTableDependentsQueryDto, ListTableDependentsResponseDto, ListTablesQueryDto } from './dto/dependents.dto';

const displayName = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(' ');

@Injectable()
export class TooljetDbDependentsService {
  constructor(
    private readonly manager: EntityManager,
    @InjectEntityManager('tooljetDb')
    private readonly tooljetDbManager: EntityManager,
    private readonly abilityService: AbilityService
  ) {}

  // Apps, modules, workflows and tables using one table. The caller's branch (default when absent), or every branch
  // with `scope=all`, which is the scope a drop checks.
  async dependents(user: User, tableId: string, query: ListTableDependentsQueryDto) {
    const { organizationId } = user;
    const table = await this.manager.findOne(InternalTable, {
      where: { id: tableId, organizationId },
      select: ['id', 'tableName'],
    });
    if (!table) throw new NotFoundException('Table not found');
    const scope = await findTableUsageScope(this.manager, organizationId, {
      branchId: query.branch_id,
      allBranches: query.scope === 'all',
    });
    if (!scope) throw new NotFoundException('Branch not found');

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
          ],
          organizationId,
        })
      ),
      findTableDependents(this.manager, this.tooljetDbManager, {
        table,
        scope,
        types: query.type ? [query.type] : undefined,
        search: query.search,
      }),
    ]);

    const start = (query.page - 1) * query.page_size;
    return plainToInstance(ListTableDependentsResponseDto, {
      resource: { id: table.id, name: table.tableName },
      summary: {
        total: found.summary.total,
        exact: found.summary.exact,
        may_use: found.summary.mayUse,
        unhydrated: found.summary.unhydrated,
      },
      items: found.items.slice(start, start + query.page_size).map((item) => ({
        id: item.id,
        slug: item.slug,
        name: item.name,
        type: item.type,
        branch_id: item.branchId,
        owner: item.ownerId ? { id: item.ownerId, name: displayName(item.ownerFirstName, item.ownerLastName) } : null,
        // A table is opened from the same page that lists it; only an app, module or workflow can be out of reach.
        has_access:
          item.type === 'table' || canEditInBuilder(permissions, item.appType as APP_TYPES, item.id, item.folderId),
        in_released_version: item.inReleasedVersion,
        may_use: item.mayUse,
        detail: item.detail,
      })),
      page: query.page,
      page_size: query.page_size,
    });
  }

  // The tables of the workspace, with `usedInCount` and filtered or sorted by usage only when the request asks for it
  // (`include=used_in`, `used_in` or a usage sort); otherwise no usage is scanned. Every branch counts unless one is
  // named, so a table is unused exactly when a drop would not be blocked.
  async withUsedIn<T extends { id: string; tableName: string }>(
    organizationId: string,
    tables: T[],
    query: ListTablesQueryDto
  ): Promise<(T | (T & { usedInCount: number }))[]> {
    if (!query.include && !query.used_in && !query.sort) return tables;
    const scope = await findTableUsageScope(this.manager, organizationId, {
      branchId: query.branch_id,
      allBranches: true,
    });
    if (!scope) throw new NotFoundException('Branch not found');

    const counts = await countTableUses(this.manager, this.tooljetDbManager, scope);
    const counted = tables
      .map((table) => ({ ...table, usedInCount: counts.get(table.id) ?? 0 }))
      .filter((table) => !query.used_in || (query.used_in === 'used') === table.usedInCount > 0);
    if (!query.sort) return counted;
    const direction = query.sort === 'used_in_desc' ? -1 : 1;
    return counted.sort(
      (a, b) =>
        direction * (a.usedInCount - b.usedInCount) ||
        a.tableName.localeCompare(b.tableName) ||
        a.id.localeCompare(b.id)
    );
  }
}
