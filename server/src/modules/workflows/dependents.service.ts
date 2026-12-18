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
import { WorkflowPinKind } from './dependents.pin';
import {
  countUnhydratedConsumers,
  countWorkflowTriggers,
  findWorkflowName,
  findWorkflowDependents,
  findWorkflowUses,
} from './dependents.repository';
import {
  ListWorkflowDependentsQueryDto,
  ListWorkflowDependentsResponseDto,
  WORKFLOW_DEPENDENT_TYPES,
  WorkflowDependentType,
} from './dto/dependents.dto';

const APP_TYPE_BY_DEPENDENT: Record<WorkflowDependentType, APP_TYPES> = {
  app: APP_TYPES.FRONT_END,
  module: APP_TYPES.MODULE,
  workflow: APP_TYPES.WORKFLOW,
};
const DEPENDENT_BY_APP_TYPE: Record<string, WorkflowDependentType> = {
  [APP_TYPES.FRONT_END]: 'app',
  [APP_TYPES.MODULE]: 'module',
  [APP_TYPES.WORKFLOW]: 'workflow',
};

const displayName = (first: string | null, last: string | null) => [first, last].filter(Boolean).join(' ');

export class WorkflowsDependentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly abilityService: AbilityService,
    private readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService
  ) {}

  // Apps, modules and workflows calling the workflow. The caller's branch (default when absent), or every branch with
  // `scope=all`, which is the scope a delete without a branch checks.
  async dependents(user: User, workflowId: string, query: ListWorkflowDependentsQueryDto) {
    const { organizationId } = user;
    const manager = this.dataSource.manager;
    if (query.branch_id) {
      const branch = await manager.findOne(WorkspaceBranch, {
        where: { id: query.branch_id, organizationId },
        select: ['id'],
      });
      if (!branch) throw new NotFoundException('Branch not found');
    }
    const workflow = await this.findWorkflow(organizationId, workflowId);

    const defaultBranchId = (await this.gitSyncConfigsUtilService.getDetails(organizationId)).options.defaultBranch.id;
    const branchId = query.branch_id ?? defaultBranchId;
    const allBranches = !query.branch_id && query.scope === 'all';
    const scopeParams = {
      workflowId: workflow.id,
      coRelationId: workflow.co_relation_id,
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

    const [found, unhydrated, triggers] = await Promise.all([
      findWorkflowDependents(manager, {
        ...scopeParams,
        types: (query.type ? [query.type] : [...WORKFLOW_DEPENDENT_TYPES]).map((t) => APP_TYPE_BY_DEPENDENT[t]),
        search: query.search,
        version: query.version,
        currentVersionId: workflow.currentVersionId,
        page: query.page,
        page_size: query.page_size,
      }),
      countUnhydratedConsumers(manager, scopeParams),
      countWorkflowTriggers(manager, workflow.id, defaultBranchId),
    ]);
    const versionOptions = found.options
      .map((option) => ({ version: option.version_name, released: option.released, count: option.count }))
      .sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }));
    return plainToInstance(ListWorkflowDependentsResponseDto, {
      resource: { id: workflow.id, name: workflow.name ?? (await findWorkflowName(manager, workflow.id)) },
      summary: { total: found.total, versions: versionOptions.length, unhydrated, ...triggers },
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
          uses_version: { kind: row.version_kind as WorkflowPinKind, name: row.version_name },
        };
      }),
      page: query.page,
      page_size: query.page_size,
    });
  }

  // The consumer apps on a branch, one entry each, by name: what the workflow editor's "used by" panel shows. Only
  // the rows of that branch: a caller on another branch is not listed on this one.
  async consumers(user: User, workflowId: string, branchId?: string) {
    const { organizationId } = user;
    const manager = this.dataSource.manager;
    const workflow = await this.findWorkflow(organizationId, workflowId);
    const defaultBranchId = (await this.gitSyncConfigsUtilService.getDetails(organizationId)).options.defaultBranch.id;
    const rows = await findWorkflowUses(manager, {
      workflowId: workflow.id,
      coRelationId: workflow.co_relation_id,
      organizationId,
      branchId: branchId ?? defaultBranchId,
      defaultBranchId,
      allBranches: false,
      exactBranch: true,
      types: Object.values(APP_TYPE_BY_DEPENDENT),
    });
    const consumers = new Map(rows.map((r) => [r.id, { id: r.id, name: r.name ?? 'Unnamed app', type: r.type }]));
    return [...consumers.values()];
  }

  // The route guard also accepts a slug or an app that is not a workflow; only a workflow of this workspace is served.
  private async findWorkflow(organizationId: string, workflowId: string): Promise<App> {
    const workflow = await this.dataSource.manager.findOne(App, {
      where: { id: workflowId, organizationId, type: APP_TYPES.WORKFLOW },
      select: ['id', 'name', 'co_relation_id', 'currentVersionId'],
    });
    if (!workflow) throw new NotFoundException('Workflow not found');
    return workflow;
  }
}
