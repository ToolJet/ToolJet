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
import { classifyPin, PinKind } from './dependents.pin';
import {
  countUnhydratedConsumers,
  findModuleUses,
  findModuleVersionsForPins,
  ModuleUseRow,
  ModuleVersionRow,
} from './dependents.repository';
import {
  ListModuleDependentsQueryDto,
  ListModuleDependentsResponseDto,
  ModuleDependentType,
  ModuleVersionOptionDto,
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

interface ResolvedPin {
  kind: PinKind;
  name: string | null;
  referenceId: string | null;
  // Identity of the version the pin names, so a name, a reference id and a legacy id of one version merge.
  key: string;
  released: boolean;
}

interface Use extends ResolvedPin {
  row: ModuleUseRow;
}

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

    const [rows, unhydrated] = await Promise.all([
      module.co_relation_id
        ? findModuleUses(manager, {
            ...scopeParams,
            types: (query.type ? [query.type] : (['app', 'module'] as ModuleDependentType[])).map(
              (t) => APP_TYPE_BY_DEPENDENT[t]
            ),
            search: query.search,
          })
        : Promise.resolve([] as ModuleUseRow[]),
      countUnhydratedConsumers(manager, scopeParams),
    ]);
    const resolved = await this.resolvePins(module, rows, branchId, defaultBranchId);
    const uses: Use[] = rows.map((row, i) => ({ row, ...resolved[i] }));

    const versionOptions = this.versionOptions(uses);
    const apps = this.groupByApp(uses, defaultBranchId, query.version);
    const start = (query.page - 1) * query.page_size;
    return plainToInstance(ListModuleDependentsResponseDto, {
      resource: { id: module.id, name: module.name ?? (await this.moduleName(module.id)) },
      summary: { total: apps.length, versions: versionOptions.length, unhydrated },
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

  private async moduleName(moduleId: string): Promise<string | null> {
    const [row] = await this.dataSource.query(
      `SELECT app_name FROM app_versions WHERE app_id = $1 AND app_name IS NOT NULL ORDER BY updated_at DESC LIMIT 1`,
      [moduleId]
    );
    return row?.app_name ?? null;
  }

  // One batched lookup for every distinct pin; branch-aware: a version of the caller's branch wins, then the default
  // branch, then any, so a version copied to a branch keeps its name.
  private async resolvePins(
    module: App,
    rows: ModuleUseRow[],
    branchId: string,
    defaultBranchId: string
  ): Promise<ResolvedPin[]> {
    const pins = [...new Set(rows.map((r) => r.pin))];
    const refs = pins
      .map((pin) => classifyPin(pin))
      .filter((c) => c.kind === 'version')
      .map((c) => c.ref);
    const versions = await findModuleVersionsForPins(this.dataSource.manager, module.id, refs);
    const rank = (v: ModuleVersionRow) =>
      (v.branch_id === branchId ? 0 : v.branch_id === defaultBranchId || v.branch_id === null ? 1 : 2) * 2 +
      (v.version_type === 'version' ? 0 : 1);
    const best = (matches: ModuleVersionRow[]) =>
      [...matches].sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))[0];
    const byPin = new Map<string, ResolvedPin>();
    for (const pin of pins) {
      const { kind, ref, isUuid } = classifyPin(pin);
      if (kind !== 'version') {
        byPin.set(pin, { kind, name: null, referenceId: null, key: kind, released: false });
        continue;
      }
      const match = best(
        versions.filter((v) => (isUuid ? v.module_reference_id === ref || v.id === ref : v.name === ref))
      );
      byPin.set(pin, {
        kind,
        name: match?.name ?? (isUuid ? null : ref),
        referenceId: match?.module_reference_id ?? null,
        key: match ? `version:${match.id}` : `pin:${pin}`,
        released: !!match && match.id === module.currentVersionId,
      });
    }
    return rows.map((r) => byPin.get(r.pin));
  }

  // Distinct stored pins in use with the number of apps on each (an app on two pins counts on both). A name, a reference
  // id and a legacy id of one version merge. A legacy name that matches no version stays, with a null reference id; only
  // a reference or legacy id that matches nothing has no name to show and is left out.
  private versionOptions(uses: Use[]): ModuleVersionOptionDto[] {
    const options = new Map<string, { option: ModuleVersionOptionDto; apps: Set<string> }>();
    for (const use of uses) {
      if (use.kind !== 'version' || use.name === null) continue;
      const entry = options.get(use.key) ?? {
        option: { name: use.name, reference_id: use.referenceId, released: use.released, count: 0 },
        apps: new Set<string>(),
      };
      entry.apps.add(use.row.id);
      entry.option.count = entry.apps.size;
      options.set(use.key, entry);
    }
    return [...options.values()]
      .map((e) => e.option)
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }) || a.count - b.count);
  }

  // One entry per app in the SQL order. With a version filter an app stays when any of its pins matches it (a draft
  // or unpinned embed always matches) and shows that pin.
  private groupByApp(uses: Use[], defaultBranchId: string, version?: string) {
    const matches = (use: Use) =>
      !version ||
      use.kind !== 'version' ||
      use.name === version ||
      use.referenceId === version ||
      use.row.pin === version;
    const apps = new Map<string, Use[]>();
    for (const use of uses) {
      if (!matches(use)) continue;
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
