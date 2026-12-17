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
import { isFloatingPin, ResolvedWorkflowPin, resolveWorkflowPins } from './dependents.pin';
import {
  countUnhydratedConsumers,
  countWorkflowTriggers,
  findVersionName,
  findWorkflowName,
  findWorkflowUses,
  findWorkflowVersionsForPins,
  WorkflowUseRow,
} from './dependents.repository';
import {
  ListWorkflowDependentsQueryDto,
  ListWorkflowDependentsResponseDto,
  WORKFLOW_DEPENDENT_TYPES,
  WorkflowDependentType,
  WorkflowVersionOptionDto,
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

interface Use extends ResolvedWorkflowPin {
  row: WorkflowUseRow;
}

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

    const [rows, unhydrated, triggers, releasedName] = await Promise.all([
      findWorkflowUses(manager, {
        ...scopeParams,
        types: (query.type ? [query.type] : [...WORKFLOW_DEPENDENT_TYPES]).map((t) => APP_TYPE_BY_DEPENDENT[t]),
        search: query.search,
      }),
      countUnhydratedConsumers(manager, scopeParams),
      countWorkflowTriggers(manager, workflow.id, defaultBranchId),
      findVersionName(manager, workflow.currentVersionId),
    ]);
    const pins = [...new Set(rows.map((r) => r.pin))];
    const versions = await findWorkflowVersionsForPins(
      manager,
      workflow.id,
      defaultBranchId,
      pins.filter((pin) => !isFloatingPin(pin))
    );
    const resolved = resolveWorkflowPins(pins, versions, releasedName);
    const uses: Use[] = rows.map((row) => ({ row, ...resolved.get(row.pin) }));

    const versionOptions = this.versionOptions(uses, releasedName);
    const apps = this.groupByApp(uses, defaultBranchId, query.version);
    const start = (query.page - 1) * query.page_size;
    return plainToInstance(ListWorkflowDependentsResponseDto, {
      resource: { id: workflow.id, name: workflow.name ?? (await findWorkflowName(manager, workflow.id)) },
      summary: { total: apps.length, versions: versionOptions.length, unhydrated, ...triggers },
      version_options: versionOptions,
      items: apps.slice(start, start + query.page_size).map((app) => {
        const { row } = app.shown;
        return {
          id: row.id,
          slug: row.slug,
          name: row.name,
          type: DEPENDENT_BY_APP_TYPE[row.type],
          branch_id: app.branchId,
          owner: row.owner_id
            ? { id: row.owner_id, name: displayName(row.owner_first_name, row.owner_last_name) }
            : null,
          has_access: canEditInBuilder(permissions, row.type as APP_TYPES, row.id, row.folder_id),
          in_released_version: app.released,
          uses_version: { kind: app.shown.kind, name: app.shown.name },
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

  // Distinct version names in use with the number of apps on each (an app on two versions counts on both). A consumer
  // that follows the released version counts under the released version's name; with nothing released it has none.
  private versionOptions(uses: Use[], releasedName: string | null): WorkflowVersionOptionDto[] {
    const options = new Map<string, Set<string>>();
    for (const use of uses) {
      if (use.name === null) continue;
      options.set(use.name, (options.get(use.name) ?? new Set()).add(use.row.id));
    }
    return [...options.entries()]
      .map(([version, apps]) => ({ version, released: version === releasedName, count: apps.size }))
      .sort((a, b) => a.version.localeCompare(b.version, undefined, { numeric: true }));
  }

  // One entry per app in the SQL order. With a version filter an app stays when any of its pins uses that version
  // (a floating pin uses the released one) and shows that pin.
  private groupByApp(uses: Use[], defaultBranchId: string, version?: string) {
    const apps = new Map<string, Use[]>();
    for (const use of uses) {
      if (version && use.name !== version) continue;
      apps.set(use.row.id, [...(apps.get(use.row.id) ?? []), use]);
    }
    return [...apps.values()].map((list) => {
      // The default branch first, then the lowest branch id; the pin on it, then the lowest pin.
      const byBranch = (x: string, y: string) =>
        Number(y === defaultBranchId) - Number(x === defaultBranchId) || x.localeCompare(y);
      const shown = [...list].sort(
        (a, b) => byBranch(a.row.use_branch_id, b.row.use_branch_id) || a.row.pin.localeCompare(b.row.pin)
      )[0];
      return {
        shown,
        branchId: shown.row.use_branch_id,
        released: list.some((u) => u.row.in_released_version),
      };
    });
  }
}
