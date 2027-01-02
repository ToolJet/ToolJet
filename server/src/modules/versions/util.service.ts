import { AppVersion, AppVersionStatus, AppVersionType } from '@entities/app_version.entity';
import { libraryPinnedTooljetDbTableIds } from '@modules/data-queries/library/library-export.util';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { InternalTable } from '@entities/internal_table.entity';
import { InternalTableRelation } from '@entities/internal_table_relation.entity';
import {
  computeMissingMigrations,
  findUnpromotedReferences,
  orderByDependencies,
} from '@modules/tooljet-db/services/tooljet-db-promote.service';
import { VersionRepository } from './repository';
import { AppVersionUpdateDto } from '@dto/app-version-update.dto';
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { IVersionUtilService } from './interfaces/IUtilService';
import { dbTransactionWrap } from '@helpers/database.helper';
import { assertVariableDefinitionMap } from '@helpers/variable-definition-map.helper';
import { App } from '@entities/app.entity';
import { Component } from '@entities/component.entity';
import { User } from '@entities/user.entity';
import { DataQuery } from '@entities/data_query.entity';
import { DataQueryFolder } from '@entities/data_query_folder.entity';
import { DataQueryFolderMapping } from '@entities/data_query_folder_mapping.entity';
import { EntityManager, IsNull, Not, In } from 'typeorm';
import { VersionsCreateService } from './services/create.service';
import { AUDIT_LOGS_REQUEST_CONTEXT_KEY } from '@modules/app/constants';
import { findTablesLiveOnDefault } from '@modules/tooljet-db/helpers/branch-scope';
import { RequestContext, DEFAULT_BRANCH } from '@modules/request-context/service';
import { VersionCreateDto } from './dto';
import { MODULE_VERSION_AUDIT_KEYS } from '@modules/modules/constants';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { AppHistoryUtilService } from '@modules/app-history/util.service';
import { v4 as uuid } from 'uuid';
import { APP_TYPES } from '@modules/apps/constants';
import { resolveAllModuleViewersForVersion, ResolvedModuleViewer } from './module-ref.util';
import { pinIsDraftSentinel, resolveAllWorkflowRefsForVersion, resolveWorkflowRef } from './workflow-ref.util';
import { readWorkflowQueryRefs } from '@helpers/workflow_query_options.helper';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import {
  assertGitSyncEditAllowedForOrg,
  assertVersionEditable,
} from '@modules/git-sync-configs/guards/git-sync-edit-guard';
import { AppsUtilService } from '@modules/apps/util.service';
import { TooljetDbRelationResolverService } from '@modules/tooljet-db/services/relation-resolver.service';
import { AppValidationService } from '@modules/app-validation/service';
import { VersionSettingsWrite } from '@modules/app-validation/types';
import { decamelizeKeysKeepingVariableMaps } from '@helpers/variable-map-keys.helper';

/**
 * A table that resolves in the target environment but hasn't caught up on all its migrations yet.
 * `missingParents` names the tables those migrations reference that the target lacks, so promoting
 * the table would fail until they are promoted first.
 */
export type TableBehindWarning = {
  tableId: string;
  tableName: string;
  missingCount: number;
  missingParents: string[];
};

const NESTED_WORKFLOW_PINS_BLOCKED = 'NESTED_WORKFLOW_PINS_BLOCKED';

// `neededByApp` is false for a table only the app's tables reference. `cycleWith` lists the other tables
// that reference it back, directly or through others: none of them can be promoted first.
export type PromotableTable = { table: InternalTable; neededByApp: boolean; dependsOn: string[]; cycleWith: string[] };

export const promotableTablesPayload = (promotable: PromotableTable[]) =>
  promotable.map(({ table, neededByApp, dependsOn, cycleWith }) => ({
    id: table.id,
    name: table.tableName,
    needed_by_app: neededByApp,
    depends_on: dependsOn,
    cycle_with: cycleWith,
  }));

@Injectable()
export class VersionUtilService implements IVersionUtilService {
  private readonly logger = new Logger(VersionUtilService.name);

  constructor(
    protected readonly versionRepository: VersionRepository,
    protected readonly createVersionService: VersionsCreateService,
    protected readonly appEnvironmentUtilService: AppEnvironmentUtilService,
    protected readonly appHistoryUtilService: AppHistoryUtilService,
    protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService,
    protected readonly appsUtilService: AppsUtilService,
    protected readonly relationResolverService: TooljetDbRelationResolverService,
    protected readonly appValidationService: AppValidationService
  ) {}
  protected mergeDeep(target, source, seen = new WeakMap()) {
    if (!this.isObject(target)) {
      target = {};
    }

    if (!this.isObject(source)) {
      return target;
    }

    if (seen.has(source)) {
      return seen.get(source);
    }
    seen.set(source, target);

    for (const key in source) {
      if (this.isObject(source[key])) {
        if (!target[key]) {
          Object.assign(target, { [key]: {} });
        }
        this.mergeDeep(target[key], source[key], seen);
      } else {
        Object.assign(target, { [key]: source[key] });
      }
    }

    return target;
  }

  protected isObject(obj) {
    return obj && typeof obj === 'object';
  }

  async updateVersion(appVersion: AppVersion, appVersionUpdateDto: AppVersionUpdateDto, manager?: EntityManager) {
    // Every route that writes globalSettings (general version update, settings update) lands here.
    assertVariableDefinitionMap(appVersionUpdateDto?.globalSettings?.variables, 'globalSettings.variables');
    const touched = ['homePageId', 'globalSettings', 'pageSettings'].filter(
      (field) => appVersionUpdateDto?.[field] !== undefined
    );

    const editableParams = {};

    const { globalSettings, homePageId, pageSettings, name } = appVersion;

    if (appVersionUpdateDto?.homePageId && homePageId !== appVersionUpdateDto.homePageId) {
      editableParams['homePageId'] = appVersionUpdateDto.homePageId;
    }

    if (appVersionUpdateDto?.globalSettings) {
      editableParams['globalSettings'] = {
        ...globalSettings,
        ...appVersionUpdateDto.globalSettings,
      };
    }

    if (appVersionUpdateDto?.pageSettings) {
      editableParams['pageSettings'] = {
        ...this.mergeDeep(pageSettings, appVersionUpdateDto.pageSettings),
      };
    }

    if (typeof appVersionUpdateDto?.showViewerNavigation === 'boolean') {
      editableParams['showViewerNavigation'] = appVersionUpdateDto.showViewerNavigation;
    }

    if (appVersionUpdateDto?.name && name !== appVersionUpdateDto.name) {
      editableParams['name'] = appVersionUpdateDto.name;
    }

    if (appVersionUpdateDto?.status && appVersion.status !== appVersionUpdateDto.status) {
      if (appVersion.status !== AppVersionStatus.DRAFT || appVersionUpdateDto.status !== AppVersionStatus.PUBLISHED) {
        throw new BadRequestException('Invalid version status transition');
      }
      editableParams['status'] = appVersionUpdateDto.status;
      // branch_id is NOT NULL now and the old chk_app_versions_branched_implies_draft CHECK
      // was dropped — PUBLISHED version rows live on the default branch, so the status flip
      // no longer detaches branch_id (the row keeps its default-branch id).
    }
    if (
      appVersionUpdateDto?.description !== undefined &&
      appVersionUpdateDto?.description !== null &&
      appVersion.description !== appVersionUpdateDto.description
    ) {
      editableParams['description'] = appVersionUpdateDto.description;
    }

    // A content edit (global/page settings, home page, viewer nav) to a git-synced draft on the
    // default branch is not allowed — those changes must be made on a feature branch. A pure
    // status change (publish/release) is NOT a content edit and stays allowed.
    const hasContentEdit =
      'globalSettings' in editableParams ||
      'pageSettings' in editableParams ||
      'homePageId' in editableParams ||
      'showViewerNavigation' in editableParams;

    // DB write. Wrap in a transaction so the optional post-publish hook below
    // commits atomically with the status change.
    const runWrite = async (mgr: EntityManager) => {
      if (hasContentEdit) {
        // Saved (published/released) versions are immutable — block content edits regardless of git
        // state. A pure status flip (publish/release) is not a content edit and is allowed through.
        assertVersionEditable(appVersion.status);
        const app = await mgr.findOne(App, {
          where: { id: appVersion.appId },
          select: ['id', 'organizationId', 'currentVersionId'],
        });
        // The released version (App.currentVersionId) is frozen too: releasing only repoints the
        // pointer and leaves a DRAFT status, so a non-UI client (MCP/PAT) could still edit it.
        if (app?.currentVersionId === appVersion.id) {
          throw new BadRequestException('You cannot update a released version');
        }
        if (app) {
          await assertGitSyncEditAllowedForOrg(
            this.gitSyncConfigsUtilService,
            app.organizationId,
            { branchId: appVersion.branchId, status: appVersion.status, isSynced: appVersion.isSynced },
            'version'
          );
        }
      }

      // After assertVersionEditable (a released version answers "not editable", not a
      // validation 400) and on the write's own manager, so the lookup sees this transaction.
      if (touched.length) {
        await this.appValidationService.check(
          'versionSettings',
          [
            {
              op: 'update',
              id: appVersion.id,
              data: {
                homePageId: appVersionUpdateDto?.homePageId,
                globalSettings: appVersionUpdateDto?.globalSettings,
                pageSettings: appVersionUpdateDto?.pageSettings,
              },
              touched,
            } as VersionSettingsWrite,
          ],
          { appVersionId: appVersion.id, manager: mgr }
        );
      }

      await this.versionRepository.updateVersion(appVersion.id, editableParams, mgr);

      // Post-publish hook: when a default-branch DRAFT VERSION row flips to
      // PUBLISHED, seed a new DRAFT on the same default branch and detach
      // branch_id from the just-published row. Mirrors the one-shot migration
      // `EnsureDefaultBranchDraftVersion1777970000000` and keeps the
      // invariant "every git-enabled app has a DRAFT on its default branch"
      // alive after every publish.
      const flippedToPublished =
        editableParams['status'] === AppVersionStatus.PUBLISHED && appVersion.status !== AppVersionStatus.PUBLISHED;
      if (flippedToPublished) {
        await this.handleDefaultBranchPublish(appVersion, mgr);
      }
    };

    if (manager) {
      await runWrite(manager);
    } else {
      await dbTransactionWrap(runWrite);
    }
  }

  /**
   * Publishes `appVersion` and moves it onto `currentEnvironmentId` in one write,
   * still firing the default-branch DRAFT → PUBLISHED hook. Deliberately bypasses
   * `updateVersion`'s DTO allow-list — that list intentionally excludes
   * `currentEnvironmentId` because environment moves for regular apps go through
   * the license/adjacency-checked flows in AppsUtilService and AppUtilService's
   * workflow promote path. Callers here (external API auto-deploy/save) already
   * own the target environment decision and need a direct, unchecked write.
   */
  async publishVersionWithEnvironment(
    appVersion: AppVersion,
    currentEnvironmentId: string,
    manager?: EntityManager,
    extraParams: Partial<Pick<AppVersion, 'name'>> = {}
  ): Promise<void> {
    const editableParams: Partial<AppVersion> = {
      status: AppVersionStatus.PUBLISHED,
      currentEnvironmentId,
      ...extraParams,
    };

    // branch_id is NOT NULL now and chk_app_versions_branched_implies_draft was dropped —
    // PUBLISHED rows live on the default branch, so the status flip doesn't detach branch_id.
    // (Mirrors updateVersion's handling above.)

    const runWrite = async (mgr: EntityManager) => {
      await this.versionRepository.updateVersion(appVersion.id, editableParams, mgr);

      if (appVersion.status !== AppVersionStatus.PUBLISHED) {
        await this.handleDefaultBranchPublish(appVersion, mgr);
      }
    };

    if (manager) {
      await runWrite(manager);
    } else {
      await dbTransactionWrap(runWrite);
    }
  }

  /**
   * Fires when a VERSION-type DRAFT on the workspace's default branch
   * transitions to PUBLISHED. Two actions:
   *
   *   1. Insert a fresh minimal DRAFT row on the same default branch. Metadata
   *      (`app_name / slug / icon / is_public` / `co_relation_id`) is sourced
   *      from the **latest saved version row** for this app (ordered by
   *      updated_at DESC) — that's the just-published row in the normal flow,
   *      but querying for it explicitly keeps the hook robust against stale
   *      in-memory entities. Satisfies `chk_app_versions_branch_metadata` and
   *      preserves continuity for the user's next edit. No child entities
   *      (pages / queries / etc.) are cloned — same model as the migration.
   *   2. Nothing else. The just-published row KEEPS its default-branch
   *      branch_id — see the closing comment in this method. An earlier
   *      model detached it here; that CHECK constraint is gone and released
   *      rows are no longer branchless.
   *
   * No-op when:
   *   - row isn't VERSION-type (sub-branch BRANCH publishes have their own flow)
   *   - row's branchId isn't the workspace's default branch (workflows, git-off
   *     non-workflow rows, etc.)
   *   - workspace has no default branch at all (git-off)
   *
   * DB operations go through repositories; only the orchestration lives here.
   */
  private async handleDefaultBranchPublish(appVersion: AppVersion, manager: EntityManager): Promise<void> {
    if (appVersion.versionType !== AppVersionType.VERSION) return;
    if (!appVersion.branchId) return;
    // Unsynced apps (never pushed to git) behave like a non-git workspace — publishing
    // shouldn't auto-seed a continuity draft. The user explicitly creates a new draft
    // when ready, same as in a non-git workspace.
    if (appVersion.isSynced === false) return;

    const parentApp = await manager.findOne(App, {
      where: { id: appVersion.appId },
      select: ['id', 'organizationId', 'type'],
    });
    if (!parentApp?.organizationId) return;

    const { options } = await this.gitSyncConfigsUtilService.getDetails(parentApp.organizationId);
    if (!options.defaultBranch || options.defaultBranch.id !== appVersion.branchId) return;

    // Source from the latest version row by updated_at — the just-published
    // row has the freshest updated_at after the UPDATE that triggered this
    // hook, so this picks it. Relations are eager-loaded because
    // setupNewVersion below walks `dataSources` + `dataSources.dataQueries`.
    const sourceVersion = await manager.findOne(AppVersion, {
      where: { appId: appVersion.appId },
      relations: ['dataSources', 'dataSources.dataQueries'],
      order: { updatedAt: 'DESC' },
    });

    // First-priority environment for the new DRAFT's currentEnvironmentId.
    // Mirrors `createVersion` (line 311) — every new DRAFT starts on the
    // org's lowest-priority (development) environment regardless of which
    // env the source was on. Falls back to the source's env if the lookup
    // fails so the column is never NULL on the inserted row.
    const firstPriorityEnv = await this.appEnvironmentUtilService.get(parentApp.organizationId, null, true, manager);

    // Step 1: random UUID name for the new draft. Mirrors branch-version
    // naming (apps/util.service.ts) — drafts are internal records that the
    // user names later via the save-version dialog, so any unique value is
    // fine. UUID is collision-free, so no _N suffix loop is needed.
    const newDraft = await manager.save(
      AppVersion,
      manager.create(AppVersion, {
        name: uuid(),
        appId: appVersion.appId,
        status: AppVersionStatus.DRAFT,
        versionType: AppVersionType.VERSION,
        branchId: options.defaultBranch.id,
        // Modules pin to a version via module_reference_id. Each new version gets a
        // fresh uuid (mirrors createVersion line 347) — never leave it NULL for a
        // module, or ModuleViewer pin resolution against this draft fails.
        ...(parentApp.type === APP_TYPES.MODULE && { moduleReferenceId: uuid() }),
        co_relation_id: sourceVersion?.co_relation_id ?? appVersion.co_relation_id,
        parentVersionId: sourceVersion?.id ?? appVersion.id,
        // A workflow's flow graph lives in `definition`, not in child entities, so
        // setupNewVersion's clone never carries it and the continuity draft would open on a
        // lone start node. Mirrors buildVersionFromParent.
        ...(parentApp.type === APP_TYPES.WORKFLOW && {
          definition: sourceVersion?.definition ?? (appVersion as any)?.definition ?? null,
        }),
        currentEnvironmentId: firstPriorityEnv?.id ?? sourceVersion?.currentEnvironmentId ?? null,
        // Inherit sync state — the just-published row was synced, so the continuity
        // draft seeded from it should stay marked synced too.
        isSynced: sourceVersion?.isSynced ?? appVersion.isSynced ?? false,
        // Same content as the saved version, so the same git commit. Without it the draft has no
        // commit recorded, and opening the app after a pull keeps it at the old content.
        hasUncommittedChanges: sourceVersion?.hasUncommittedChanges ?? false,
        syncedCommitSha: sourceVersion?.syncedCommitSha ?? null,
        syncedCommitMessage: sourceVersion?.syncedCommitMessage ?? null,
        syncedAt: sourceVersion?.syncedAt ?? null,
        gitTreeSha: sourceVersion?.gitTreeSha ?? null,
        isStub: false,
        workflowEnabled: (sourceVersion as any)?.workflowEnabled ?? (appVersion as any)?.workflowEnabled ?? false,
        appName: (sourceVersion as any)?.appName ?? (appVersion as any)?.appName ?? null,
        slug: (sourceVersion as any)?.slug ?? (appVersion as any)?.slug ?? null,
        icon: (sourceVersion as any)?.icon ?? (appVersion as any)?.icon ?? null,
        iconColor: (sourceVersion as any)?.iconColor ?? (appVersion as any)?.iconColor ?? null,
        isPublic: (sourceVersion as any)?.isPublic ?? (appVersion as any)?.isPublic ?? false,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
    );

    // Step 1b: deep-clone content from the source. Mirrors `createVersion` —
    // copies globalSettings/pageSettings/showViewerNavigation onto the new
    // DRAFT and clones pages/components/layouts/queries/event handlers (and
    // workflow bundles for workflow apps) with id remapping. Every cloned
    // child carries its own `co_relation_id` forward (see
    // VersionsCreateService — Page line 492, Component line 521, Layout
    // line 593, DataSource line 130, DataQuery line 144, EventHandler
    // lines 160/194/512/611). The new row's own co_relation_id was already
    // inherited from the source above. Without this clone the new DRAFT has
    // NULL globalSettings/pageSettings, which crashes the editor on
    // `editingVersion.globalSettings.theme = ...`.
    if (sourceVersion) {
      await this.createVersionService.setupNewVersion(newDraft, sourceVersion, parentApp.organizationId, manager);
    }

    // The just-published row stays on the default branch (branch_id is no longer detached
    // to NULL — published version rows now live on the default branch). Cross-version
    // metadata is kept consistent by the DB triggers: the new DRAFT propagates its metadata
    // to all version_type='version' rows, and published rows pull from the DRAFT — so no
    // manual branch_id detach or metadata fan-out is needed here.
  }

  async fetchVersions(appId: string): Promise<AppVersion[]> {
    return await this.versionRepository.find({
      where: { appId },
      order: {
        createdAt: 'DESC',
      },
    });
  }

  // Pre-flight checks for a new version. Shared by the inline create and the background enqueue
  // path, so a queued create fails in the modal (not later in a notification) for these errors.
  async validateVersionCreate(app: App, user: User, versionCreateDto: VersionCreateDto): Promise<string | undefined> {
    const { versionName, versionType, versionFromId } = versionCreateDto;
    const branchId = await this.resolveVersionBranchId(user, versionCreateDto);

    // A foreign/missing source is rejected up front instead of surfacing as a late worker failure.
    if (versionFromId) {
      const sourceVersion = await this.versionRepository.findOne({
        where: { id: versionFromId, appId: app.id },
        select: ['id'],
      });
      if (!sourceVersion) throw new NotFoundException('Source version not found');
    }

    if (!versionName || versionName.trim().length === 0) {
      throw new BadRequestException('Version name cannot be empty.');
    }
    const { organizationId } = user;
    // The single-draft-per-branch rule is a git-sync constraint, so enforce it only when git sync is
    // actually ON (configured + a provider enabled + licensed). getDetails().isEnabled is false when
    // git is turned off OR the license no longer covers it — so a stale/disabled org-git config row
    // (which still exists in the DB) no longer wrongly blocks version creation.
    const isGitSyncEnabled = (await this.gitSyncConfigsUtilService.getDetails(organizationId)).isEnabled;
    if (isGitSyncEnabled) {
      // Only allow one draft version of type 'version' (not branch) per branch. Runs for single-
      // and multi-branch alike (branch_id is mandatory); scoping by branchId keeps drafts on
      // different branches from conflicting.
      const isCreatingBranchVersion = versionType === AppVersionType.BRANCH;

      if (!isCreatingBranchVersion) {
        const existingDraftVersion = await this.versionRepository.findOne({
          where: {
            appId: app.id,
            status: AppVersionStatus.DRAFT,
            versionType: Not(AppVersionType.BRANCH),
            branchId: branchId ?? IsNull(),
          },
        });
        // Unsynced apps (never pushed to git) are exempt from the single-draft rule —
        // they behave like a non-git workspace until their first push/tag makes them
        // synced, at which point isSynced propagates to future drafts and this reverts
        // to enforcing one draft at a time.
        if (existingDraftVersion && existingDraftVersion.isSynced !== false) {
          throw new BadRequestException('Only one draft version is allowed when branching is enabled.');
        }
      }
    }

    // Same-name collision would otherwise surface only as a unique violation — late (in the worker)
    // for background creates. Scoped to (name, appId) only, matching the live DB constraint
    // name_app_id_app_versions_unique — it's NOT branch-scoped (the entity's @Unique(['name',
    // 'branchId']) is metadata only, not what's actually enforced), so a branch-scoped lookup here
    // would miss cross-branch collisions and still fail late in the worker. Copy matches the
    // frontend's existing 23505 message.
    const sameName = await this.versionRepository.findOne({
      where: { appId: app.id, name: versionName },
      select: ['id'],
    });
    if (sameName) throw new BadRequestException('Version name already exists.');

    return branchId;
  }

  async createVersion(app: App, user: User, versionCreateDto: VersionCreateDto, manager?: EntityManager) {
    const branchId = await this.validateVersionCreate(app, user, versionCreateDto);
    const buildVersion = (mgr: EntityManager) =>
      this.buildVersionFromParent(app, user, versionCreateDto, branchId, mgr);
    return manager ? buildVersion(manager) : dbTransactionWrap(buildVersion);
  }

  /**
   * Atomically replace the single default-branch DRAFT with a fresh one cloned from a saved
   * version. Git single-branch keeps exactly one draft on the default branch, so a naive
   * delete-then-create is blocked by the last-draft delete guard and create-then-delete by the
   * single-draft create guard. Doing both in one transaction sidesteps both: the existing DRAFT
   * is dropped and the replacement created before anything commits. Only the DRAFT is touched —
   * the released/current version is never removed.
   */
  async replaceDraftVersion(app: App, user: User, versionCreateDto: VersionCreateDto): Promise<any> {
    const branchId = await this.resolveVersionBranchId(user, versionCreateDto);
    if (!versionCreateDto.versionName || versionCreateDto.versionName.trim().length === 0) {
      throw new BadRequestException('Version name cannot be empty.');
    }
    return dbTransactionWrap(async (manager: EntityManager) => {
      // The source must be a saved (published/released) version — a draft is created by patching a
      // saved version, never by copying another draft.
      const versionFrom = await manager.findOne(AppVersion, {
        where: { id: versionCreateDto.versionFromId, appId: app.id },
        select: ['id', 'status'],
      });
      if (!versionFrom || versionFrom.status === AppVersionStatus.DRAFT) {
        throw new BadRequestException('A draft can only be created from a saved version.');
      }

      // Replace applies to a SYNCED app: git single-branch keeps exactly one draft tied to the
      // default branch, so a new draft can only be made by swapping the existing one. (Unsynced apps
      // are exempt from the single-draft rule and create drafts freely — they never take this path.)
      const existingDraft = await manager.findOne(AppVersion, {
        where: {
          appId: app.id,
          status: AppVersionStatus.DRAFT,
          versionType: Not(AppVersionType.BRANCH),
          branchId: branchId ?? IsNull(),
        },
      });
      if (existingDraft && existingDraft.id !== app.currentVersionId) {
        // Drop the current draft (deleteById cascades pages / components / queries;
        // cleanupQueryFolderData removes the query-folder mappings first).
        await this.cleanupQueryFolderData(manager, existingDraft.id);
        await this.versionRepository.deleteById(existingDraft.id, manager);
      }

      const newDraft = await this.buildVersionFromParent(app, user, versionCreateDto, branchId, manager);
      if (newDraft?.id) {
        // The draft's content is the saved version's, not any git commit's: no git_tree_sha
        // (a stale one inherited from the replaced draft would claim it matches git).
        const updates: Partial<AppVersion> = { gitTreeSha: null };
        // When replacing an existing draft, keep ITS sync state (a synced app stays synced) rather than
        // inheriting the source version's own flag — a saved version created before the app was synced
        // would otherwise mark the draft unsynced. With no draft to replace, buildVersionFromParent's
        // inherited value (from the source version) stands.
        if (existingDraft) {
          updates.isSynced = existingDraft.isSynced !== false;
          newDraft.is_synced = updates.isSynced;
        }
        // On a synced app the restored content is a change git does not have yet. Flag it, so opening
        // the app keeps it instead of reloading the draft from git, and a pull waits until it is pushed.
        if (updates.isSynced ?? newDraft.is_synced) {
          updates.hasUncommittedChanges = true;
          newDraft.has_uncommitted_changes = true;
        }
        await manager.update(AppVersion, { id: newDraft.id }, updates);
        newDraft.git_tree_sha = null;
      }
      return newDraft;
    });
  }

  /**
   * Resolve the branch id a new version lands on: the forwarded branch id, else the org's
   * default branch. branch_id is NOT NULL on app_versions for every app type now (see
   * 1782400000000-BackfillWorkflowBranchIdAndEnforceNotNull), so every type needs a real value.
   */
  private async resolveVersionBranchId(user: User, versionCreateDto: VersionCreateDto): Promise<string | undefined> {
    const defaultBranchId = (await this.gitSyncConfigsUtilService.getDetails(user.organizationId)).options.defaultBranch
      ?.id;
    return versionCreateDto.branchId ?? defaultBranchId ?? undefined;
  }

  /**
   * Builds + persists a new DRAFT version cloned from versionFromId within the given transaction.
   * Extracted from createVersion so the atomic replace flow can reuse it WITHOUT re-running the
   * single-draft guard (replaceDraftVersion has already freed the slot in the same transaction).
   */
  private async buildVersionFromParent(
    app: App,
    user: User,
    versionCreateDto: VersionCreateDto,
    branchId: string | undefined,
    manager: EntityManager
  ): Promise<any> {
    const { versionName, versionFromId, versionDescription, versionType } = versionCreateDto;
    const { organizationId } = user;

    const versionFrom = await manager.findOneOrFail(AppVersion, {
      where: { id: versionFromId, appId: app.id },
      relations: ['dataSources', 'dataSources.dataQueries'],
    });

    const firstPriorityEnv = await this.appEnvironmentUtilService.get(organizationId, null, true, manager);

    // Every type — including workflows — carries slug/appName/icon/isPublic on app_versions,
    // and every row for a given branch carries the same values. Carry them over from the
    // parent version so the new row stays consistent with the rest of the app; branch_id is
    // NOT NULL for every type now, and chk_app_versions_branch_metadata requires app_name AND
    // slug to be non-null whenever branch_id is set, so this can't be skipped for workflows.
    const appVersion = await manager.save(
      AppVersion,
      manager.create(AppVersion, {
        name: versionName,
        appId: app.id,
        definition: versionFrom?.definition,
        currentEnvironmentId: firstPriorityEnv?.id,
        createdAt: new Date(),
        updatedAt: new Date(),
        status: AppVersionStatus.DRAFT,
        parentVersionId: versionFromId ? versionFromId : null,
        description: versionDescription ? versionDescription : null,
        versionType: versionType ? versionType : AppVersionType.VERSION,
        createdBy: user.id,
        co_relation_id: app.co_relation_id,
        // Inherit sync state from the source version — an app that's already synced to git should
        // stay marked synced for its new draft, not reset to false and treated as never-pushed.
        isSynced: versionFrom?.isSynced ?? false,
        ...(app.type === APP_TYPES.MODULE && { moduleReferenceId: uuid() }),
        ...(branchId && { branchId }),
        slug: versionFrom?.slug ?? app.id,
        appName: versionFrom?.appName ?? app.name ?? app.id,
        icon: versionFrom?.icon ?? null,
        iconColor: versionFrom?.iconColor ?? null,
        isPublic: versionFrom?.isPublic ?? false,
        // Must survive a revert: replaceDraftVersion deletes and recreates the default branch's
        // DRAFT, and propagate_workflow_enabled then fans whatever this row holds across every
        // published row of the workflow.
        workflowEnabled: versionFrom?.workflowEnabled ?? false,
      })
    );

    await this.createVersionService.setupNewVersion(appVersion, versionFrom, organizationId, manager);

    //APP_VERSION_CREATE audit
    RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
      userId: user.id,
      organizationId: user.organizationId,
      resourceId: app.id,
      resourceName: app.name,
      ...(app.type === 'module' && { actionType: MODULE_VERSION_AUDIT_KEYS.CREATE }),
      metadata: {
        data: {
          updatedAppVersionName: versionCreateDto.versionName,
          updatedAppVersionFrom: versionCreateDto.versionFromId,
          updatedAppVersionEnvironment: versionCreateDto.environmentId,
        },
      },
    });

    return decamelizeKeysKeepingVariableMaps(appVersion);
  }

  /**
   * "Save version" for a feature-branch draft. A BRANCH-type row can never be
   * PUBLISHED in place — chk_app_versions_branch_type_implies_draft_branched
   * requires it stay a DRAFT — so this clones the branch draft's content into a
   * new VERSION-type row that's PUBLISHED from creation. The branch's own draft
   * row is left untouched. Unlike createVersion, this skips the
   * one-draft-per-branch precheck entirely — it never creates an editable draft.
   *
   * The new row targets the org's DEFAULT branch id, not the source branch's id.
   * enforce_app_versions_app_name_branch_unique only exempts same-app_id
   * collisions on the default branch — on any other branch it blocks even a
   * matching app_id, so reusing the feature branch's id here would collide with
   * the branch draft's own (app_name, branch_id) row. This also matches the
   * design intent: the saved version is meant to surface on the default branch.
   */
  async createPublishedVersionFromBranchDraft(
    app: App,
    user: User,
    versionCreateDto: VersionCreateDto,
    manager?: EntityManager
  ) {
    const { versionName, versionFromId, versionDescription } = versionCreateDto;
    if (!versionName || versionName.trim().length === 0) {
      throw new BadRequestException('Version name cannot be empty.');
    }
    const { organizationId } = user;
    const gitDetails = await this.gitSyncConfigsUtilService.getDetails(organizationId);
    const defaultBranchId = gitDetails.options?.defaultBranch?.id ?? null;

    const result = await dbTransactionWrap(async (manager: EntityManager) => {
      const versionFrom = await manager.findOneOrFail(AppVersion, {
        where: { id: versionFromId, appId: app.id },
        relations: ['dataSources', 'dataSources.dataQueries'],
      });

      const appVersion = await manager.save(
        AppVersion,
        manager.create(AppVersion, {
          name: versionName,
          appId: app.id,
          definition: versionFrom?.definition,
          currentEnvironmentId: versionFrom?.currentEnvironmentId,
          createdAt: new Date(),
          updatedAt: new Date(),
          status: AppVersionStatus.PUBLISHED,
          parentVersionId: versionFromId,
          description: versionDescription ? versionDescription : null,
          versionType: AppVersionType.VERSION,
          createdBy: user.id,
          co_relation_id: app.co_relation_id,
          // A version saved while git sync is on is committed to git (the feature-branch save flow
          // pushes/tags its content), so the version surfaced on the default branch's version list
          // must be marked synced — otherwise it wrongly shows as never-pushed. This branch-draft save
          // path only runs in a multi-branch git-enabled workspace, so this is effectively always
          // true; gating on isEnabled keeps it correct if the license has lapsed.
          isSynced: gitDetails.isEnabled === true,
          // Target the default branch, not the source branch — see method doc.
          // chk_app_versions_branch_metadata requires appName/slug when branch_id is set (every
          // type now, including workflows), and both are inherited below with a non-null fallback.
          branchId: defaultBranchId,
          ...(app.type === APP_TYPES.MODULE && { moduleReferenceId: uuid() }),
          slug: versionFrom?.slug ?? app.id,
          appName: versionFrom?.appName ?? app.name ?? app.id,
          icon: versionFrom?.icon ?? null,
          iconColor: versionFrom?.iconColor ?? null,
          isPublic: versionFrom?.isPublic ?? false,
          workflowEnabled: versionFrom?.workflowEnabled ?? false,
        })
      );

      await this.createVersionService.setupNewVersion(appVersion, versionFrom, organizationId, manager);

      //APP_VERSION_CREATE audit
      RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
        userId: user.id,
        organizationId: user.organizationId,
        resourceId: app.id,
        resourceName: app.name,
        metadata: {
          data: {
            updatedAppVersionName: versionName,
            updatedAppVersionFrom: versionFromId,
          },
        },
      });

      return decamelizeKeysKeepingVariableMaps(appVersion);
    });
    return result;
  }

  protected async checkModuleVersionInUse(versionId: string, manager: EntityManager): Promise<void> {
    try {
      // moduleVersionId.value stores the module_reference_id (current), the app_version id (legacy), or version name (legacy)
      const results = await manager
        .createQueryBuilder(Component, 'component')
        .innerJoin('component.page', 'page')
        .innerJoin('page.appVersion', 'appVersion')
        .innerJoin(App, 'app', 'app.id = appVersion.appId')
        .select('DISTINCT app.name', 'appName')
        .where('component.type = :type', { type: 'ModuleViewer' })
        .andWhere('appVersion.isStub = false')
        .andWhere(
          `(component.properties::jsonb -> 'moduleVersionId' ->> 'value') IN (
             SELECT unnest(ARRAY[av.id::text, av.module_reference_id::text, av.name])
             FROM app_versions av WHERE av.id = :versionId
           )`,
          { versionId }
        )
        .getRawMany();

      if (results.length > 0) {
        const appNames = results.map((r) => r.appName).filter(Boolean);
        const nameList = appNames.length > 0 ? appNames.join('\n') : 'one or more apps';
        throw new BadRequestException(`Cannot delete this version.\nUsed by:\n${nameList}`);
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      this.logger.error('Failed to check if module version is in use', error?.stack || error);
      throw new BadRequestException('Failed to check if module version is in use');
    }
  }

  private async isWorkflowVersion(versionId: string, manager: EntityManager): Promise<boolean> {
    const [app] = await manager.query(
      `SELECT a.type FROM apps a JOIN app_versions av ON av.app_id = a.id WHERE av.id = $1`,
      [versionId]
    );
    return app?.type === APP_TYPES.WORKFLOW;
  }

  // Twin of checkDraftModulesInApp for embedded workflows. Blocks on what a pin RESOLVES TO,
  // never on what it says, so a future sentinel needs no change here.
  //
  // Unlike the module twin, an absent pin is NOT an offender: for a workflow query it means
  // "run whatever's released", which is a legitimate published target.
  async checkDraftWorkflowsInApp(versionId: string, organizationId: string, manager: EntityManager): Promise<void> {
    try {
      const defaultBranchId =
        (await this.gitSyncConfigsUtilService.getDetails(organizationId)).options.defaultBranch?.id ?? null;

      const refs = await resolveAllWorkflowRefsForVersion(manager, versionId, organizationId, defaultBranchId);
      if (refs.length === 0) return;

      const dataQueries = await manager.find(DataQuery, {
        where: { id: In(refs.map((r) => r.dataQueryId)) },
        select: ['id', 'options'],
      });
      const optionsByDataQueryId = new Map(dataQueries.map((dq) => [dq.id, dq.options]));

      const coRels = Array.from(new Set(refs.map((r) => r.workflowCoRel)));
      const workflowApps: { coRel: string; name: string }[] = await manager.query(
        `SELECT DISTINCT ON (a.co_relation_id) a.co_relation_id AS "coRel",
                COALESCE(a.name, (
                  SELECT av.app_name FROM app_versions av
                  WHERE av.app_id = a.id AND av.app_name IS NOT NULL
                  ORDER BY av.created_at DESC LIMIT 1
                )) AS "name"
         FROM apps a
         WHERE a.co_relation_id::text = ANY($1) AND a.type = $2 AND a.organization_id = $3
         ORDER BY a.co_relation_id, a.created_at ASC`,
        [coRels, APP_TYPES.WORKFLOW, organizationId]
      );
      const nameByCoRel = new Map(workflowApps.map((w) => [w.coRel, w.name]));

      type Offender = { name: string; kind: 'no-row' | 'invalid-pin' | 'draft-pinned'; followsDraft?: boolean };
      const offenders: Offender[] = [];
      const seenCoRel = new Set<string>();

      for (const ref of refs) {
        if (seenCoRel.has(ref.workflowCoRel)) continue;
        seenCoRel.add(ref.workflowCoRel);
        const name = nameByCoRel.get(ref.workflowCoRel) ?? 'unknown workflow';

        // consumerBranchId omitted deliberately: the question here is whether the target is
        // publishable, not which branch to follow, so __current_branch__ resolves to the
        // default-branch draft and is caught by the DRAFT check below.
        let resolved: { appId: string | null; appVersionId: string | null };
        try {
          resolved = await resolveWorkflowRef(
            manager,
            optionsByDataQueryId.get(ref.dataQueryId) ?? {},
            organizationId,
            defaultBranchId
          );
        } catch {
          // A draft-following pin throws once that draft has been saved; it is still pinned to a draft.
          const { workflowVersionId } = readWorkflowQueryRefs(optionsByDataQueryId.get(ref.dataQueryId));
          offenders.push({ name, kind: 'invalid-pin', followsDraft: pinIsDraftSentinel(workflowVersionId) });
          continue;
        }

        if (!resolved.appVersionId) {
          offenders.push({ name, kind: 'no-row' });
          continue;
        }

        const row = await manager.findOne(AppVersion, {
          where: { id: resolved.appVersionId },
          select: ['id', 'status'],
        });
        if (!row || row.status === AppVersionStatus.DRAFT) {
          offenders.push({ name, kind: 'draft-pinned' });
        }
      }

      if (offenders.length === 0) return;

      const formatEntry = (o: Offender) =>
        o.kind === 'no-row'
          ? `Workflow "${o.name}" has no saved version yet. Save the workflow first.`
          : o.kind === 'invalid-pin'
            ? `Workflow "${o.name}" pin is invalid. Pin a saved version.`
            : `Workflow "${o.name}" has a draft version pinned. Pin a saved version.`;

      const workflowList = offenders.map(formatEntry).join(' ');
      const blockedDialog =
        offenders.every((o) => o.kind === 'draft-pinned' || o.followsDraft) &&
        (await this.isWorkflowVersion(versionId, manager))
          ? {
              code: NESTED_WORKFLOW_PINS_BLOCKED,
              action: 'save',
              workflows: offenders.map(({ name }) => ({ name })),
            }
          : {};
      throw new BadRequestException({
        message: {
          error:
            offenders.length === 1
              ? `Save blocked - ${formatEntry(offenders[0])}`
              : `Save blocked - ${offenders.length} workflows need saving. ${workflowList}`,
          details: workflowList,
          ...blockedDialog,
        },
      });
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      this.logger.error('Failed to check draft workflows in app', error?.stack || error);
      throw new BadRequestException('Failed to validate workflow versions');
    }
  }

  async checkDraftModulesInApp(versionId: string, organizationId: string, manager: EntityManager): Promise<void> {
    try {
      // Resolve pins to runtime rows. Strict policy — block:
      //   no-row             — module unusable (zero candidate rows or module app missing)
      //   orphan-fallback    — UUID pin matched no row; runtime drifts to active draft
      //   unpinned-fallback  — pin empty; runtime drifts to active draft
      //   pin-hit + DRAFT    — pin points directly at the editing draft
      const defaultBranchId =
        (await this.gitSyncConfigsUtilService.getDetails(organizationId)).options.defaultBranch?.id ?? null;
      const resolved = await resolveAllModuleViewersForVersion(manager, versionId, organizationId, defaultBranchId);
      const offenders = resolved.filter(
        (v) =>
          v.matchKind === 'no-row' ||
          v.matchKind === 'orphan-fallback' ||
          v.matchKind === 'unpinned-fallback' ||
          (v.resolved && v.resolved.status === AppVersionStatus.DRAFT)
      );

      if (offenders.length > 0) {
        const seen = new Set<string>();
        const unique: ResolvedModuleViewer[] = [];
        for (const o of offenders) {
          // componentId tiebreaker — prevents malformed components collapsing to one bucket.
          const key = o.moduleName ?? (o.moduleAppCoRel || o.componentId);
          if (seen.has(key)) continue;
          seen.add(key);
          unique.push(o);
        }
        const formatEntry = (m: ResolvedModuleViewer) => {
          const name = m.moduleName ?? 'unknown module';
          if (m.matchKind === 'no-row') {
            return `Module "${name}" has no saved version yet. Save the module first.`;
          }
          if (m.matchKind === 'orphan-fallback') {
            return `Module "${name}" pin is invalid. Pin a saved version.`;
          }
          if (m.matchKind === 'unpinned-fallback') {
            return `Module "${name}" has active draft pinned. Pin a saved version.`;
          }
          // pin-hit + DRAFT remaining.
          return `Module "${name}" has active draft pinned. Pin a saved version.`;
        };
        const moduleList = unique.map(formatEntry).join(' ');
        const message =
          unique.length === 1
            ? `Save blocked - ${formatEntry(unique[0])}`
            : `Save blocked - ${unique.length} modules need saving. ${moduleList}`;
        throw new BadRequestException({
          message: { error: message, details: moduleList },
        });
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      this.logger.error('Failed to check draft modules in app', error?.stack || error);
      throw new BadRequestException('Failed to validate module versions');
    }
  }

  async checkModulesPromotableToEnvironment(
    versionId: string,
    targetEnvironmentName: string,
    targetPriority: number,
    organizationId: string,
    manager: EntityManager
  ): Promise<void> {
    try {
      // Resolve pins; flag row below target env priority. Strict: no-row, orphan-fallback,
      // unpinned-fallback also block — runtime fallback isn't a stable promote target.
      const defaultBranchId =
        (await this.gitSyncConfigsUtilService.getDetails(organizationId)).options.defaultBranch?.id ?? null;
      const resolved = await resolveAllModuleViewersForVersion(manager, versionId, organizationId, defaultBranchId);
      const offenders = resolved.filter((v) => {
        if (
          v.matchKind === 'no-row' ||
          v.matchKind === 'orphan-fallback' ||
          v.matchKind === 'unpinned-fallback' ||
          !v.resolved
        ) {
          return true;
        }
        const priority = v.resolved.envPriority;
        return priority === null || priority < targetPriority;
      });

      if (offenders.length > 0) {
        const seen = new Set<string>();
        const unique: ResolvedModuleViewer[] = [];
        for (const o of offenders) {
          // componentId tiebreaker — prevents malformed components collapsing to one bucket.
          const key = o.moduleName ?? (o.moduleAppCoRel || o.componentId);
          if (seen.has(key)) continue;
          seen.add(key);
          unique.push(o);
        }
        const formatEntry = (m: ResolvedModuleViewer) => {
          const name = m.moduleName ?? 'unknown module';
          if (m.matchKind === 'no-row') {
            return `Module "${name}" has no saved version. Save the module first.`;
          }
          if (m.matchKind === 'orphan-fallback') {
            return `Module "${name}" pin is invalid. Pin a saved version.`;
          }
          if (m.matchKind === 'unpinned-fallback') {
            return `Module "${name}" has active draft pinned. Pin a saved version.`;
          }
          // pin-hit + env priority below target.
          const versionName = m.resolved?.versionName ?? 'unresolved';
          return `Module "${name}" version "${versionName}" not promoted to ${targetEnvironmentName} yet.`;
        };
        const moduleList = unique.map(formatEntry).join(' ');
        const message =
          unique.length === 1
            ? `Promote blocked - ${formatEntry(unique[0])}`
            : `Promote blocked - ${unique.length} dependent modules need attention. ${moduleList}`;
        throw new BadRequestException({
          message: { error: message, details: moduleList },
        });
      }
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      this.logger.error('Failed to check module environment availability', error?.stack || error);
      throw new BadRequestException('Failed to validate module versions for promote');
    }
  }

  // The version's ToolJet Database tables with no relation in the target environment. `resolved` is null
  // when the version uses no tables.
  //
  // `offenders` alone block the promote; `promotable` adds the tables they reference, parents first.
  async findTablesMissingInEnvironment(
    appId: string,
    versionId: string,
    targetEnvironmentId: string,
    sourceEnvironmentId: string,
    organizationId: string,
    manager: EntityManager
  ): Promise<{ resolved: Map<string, string> | null; offenders: InternalTable[]; promotable: PromotableTable[] }> {
    const tables = await this.appsUtilService.findTooljetDbTables(appId, versionId);
    // Pinned library queries run in the target environment too: their tables must be there as well.
    const libraryTableIds = await libraryPinnedTooljetDbTableIds(manager, versionId, organizationId);
    const tableIds = [...new Set([...tables.map((t) => t.table_id), ...libraryTableIds])];
    if (!tableIds.length) return { resolved: null, offenders: [], promotable: [] };

    const resolved = await RequestContext.runWithTjdbBranch(DEFAULT_BRANCH, () =>
      this.relationResolverService.resolve(organizationId, tableIds, targetEnvironmentId, manager)
    );
    const offenderIds = await findTablesLiveOnDefault(
      manager,
      organizationId,
      tableIds.filter((id) => !resolved.has(id))
    );
    const offenders = offenderIds.length ? await manager.find(InternalTable, { where: { id: In(offenderIds) } }) : [];
    let promotable: PromotableTable[];
    try {
      promotable = await this.orderWithReferencedTables(
        offenders,
        targetEnvironmentId,
        sourceEnvironmentId,
        organizationId,
        manager
      );
    } catch (error) {
      if (error instanceof ForbiddenException) throw error;
      // Best effort: without the referenced tables the block still names the tables the app queries.
      this.logger.warn(`Could not look up the tables referenced by the missing tables: ${error?.message ?? error}`);
      promotable = offenders.map((table) => ({ table, neededByApp: true, dependsOn: [], cycleWith: [] }));
    }
    return { resolved, offenders, promotable };
  }

  private async orderWithReferencedTables(
    offenders: InternalTable[],
    targetEnvironmentId: string,
    sourceEnvironmentId: string,
    organizationId: string,
    manager: EntityManager
  ): Promise<PromotableTable[]> {
    const tableById = new Map(offenders.map((table) => [table.id, table]));
    const dependsOn = new Map<string, string[]>();

    let level = offenders;
    while (level.length) {
      const sourceRelationIds = await RequestContext.runWithTjdbBranch(DEFAULT_BRANCH, () =>
        this.relationResolverService.resolve(
          organizationId,
          level.map((table) => table.id),
          sourceEnvironmentId,
          manager
        )
      );
      const sourceRelations = sourceRelationIds.size
        ? await manager.find(InternalTableRelation, { where: { id: In([...sourceRelationIds.values()]) } })
        : [];
      const sourceRelationById = new Map(sourceRelations.map((relation) => [relation.id, relation]));

      const nextLevel: InternalTable[] = [];
      for (const table of level) {
        // No source relation: nothing to replay from, so nothing it could be waiting on.
        const sourceRelation = sourceRelationById.get(sourceRelationIds.get(table.id));
        const parents = sourceRelation
          ? await findUnpromotedReferences(
              organizationId,
              table,
              sourceRelation,
              targetEnvironmentId,
              sourceRelation.branchId,
              manager
            )
          : [];
        dependsOn.set(
          table.id,
          parents.map((parent) => parent.id)
        );
        for (const parent of parents) {
          if (tableById.has(parent.id)) continue;
          tableById.set(parent.id, parent);
          nextLevel.push(parent);
        }
      }
      level = nextLevel;
    }

    const offenderIds = new Set(offenders.map((table) => table.id));
    const { ordered, cycles } = orderByDependencies([...tableById.keys()], dependsOn);
    return ordered.map((id) => ({
      table: tableById.get(id),
      neededByApp: offenderIds.has(id),
      dependsOn: dependsOn.get(id) ?? [],
      cycleWith: (cycles.find((cycle) => cycle.includes(id)) ?? []).filter((other) => other !== id),
    }));
  }

  /**
   * Second dependency type promote must validate, same shape as checkModulesPromotableToEnvironment:
   * a query against a ToolJet DB table that hasn't reached the target environment yet would 404 at
   * runtime, so promote blocks instead. Offender lookup is one query (relationResolverService.resolve
   * batches on IN), not one per table. A table the default branch no longer has (dropped, or only
   * ever on another branch) never blocks. `versionId` scopes findTooljetDbTables to the version being
   * promoted, same as checkModulesPromotableToEnvironment scopes on it — an abandoned draft's stale
   * table reference must never block a different version's promote.
   *
   * Once every table clears the hard block, a second, additive pass warns (never blocks) on tables
   * that resolve in the target but are missing migrations there - "resolves" only means a relation
   * row exists, not that it is caught up. A table with no relation in the source environment yet
   * (e.g. created directly in a higher environment) has nothing to compare against and is silently
   * skipped.
   */
  async checkTablesPromotableToEnvironment(
    appId: string,
    versionId: string,
    targetEnvironmentId: string,
    targetEnvironmentName: string,
    sourceEnvironmentId: string,
    organizationId: string,
    manager: EntityManager
  ): Promise<{ warnings: TableBehindWarning[] }> {
    try {
      const { resolved, offenders, promotable } = await this.findTablesMissingInEnvironment(
        appId,
        versionId,
        targetEnvironmentId,
        sourceEnvironmentId,
        organizationId,
        manager
      );
      if (!resolved) return { warnings: [] };
      if (offenders.length) {
        const names = offenders.map((t) => t.tableName);
        const tableList = names.join(', ');
        const message =
          names.length === 1
            ? `Promote blocked - table "${names[0]}" not available in ${targetEnvironmentName}. Promote the table first.`
            : `Promote blocked - ${names.length} tables not available in ${targetEnvironmentName}: ${tableList}. Promote the tables first.`;
        throw new BadRequestException({
          message: {
            error: message,
            details: tableList,
            code: 'TABLES_NOT_IN_TARGET_ENVIRONMENT',
            tables: promotableTablesPayload(promotable),
          },
        });
      }

      const warnings = await this.findTablesBehindTarget(organizationId, sourceEnvironmentId, resolved, manager);
      return { warnings };
    } catch (error) {
      // ForbiddenException: relationResolverService.resolve() throws it (unlicensed org resolving
      // to a non-default environment) — a real 403, not a validation failure, so it must pass
      // through same as BadRequestException rather than get flattened into a misleading 400.
      if (error instanceof BadRequestException || error instanceof ForbiddenException) throw error;
      this.logger.error('Failed to check table environment availability', error?.stack || error);
      throw new BadRequestException('Failed to validate tooljet database tables for promote');
    }
  }

  private async findTablesBehindTarget(
    organizationId: string,
    sourceEnvironmentId: string,
    targetResolved: Map<string, string>,
    manager: EntityManager
  ): Promise<TableBehindWarning[]> {
    const tableIds = [...targetResolved.keys()];
    const sourceResolved = await RequestContext.runWithTjdbBranch(DEFAULT_BRANCH, () =>
      this.relationResolverService.resolve(organizationId, tableIds, sourceEnvironmentId, manager)
    );

    const pairs = tableIds.flatMap((tableId) => {
      const sourceRelationId = sourceResolved.get(tableId);
      return sourceRelationId ? [{ tableId, sourceRelationId, targetRelationId: targetResolved.get(tableId) }] : [];
    });
    if (!pairs.length) return [];

    const relationIds = pairs.flatMap((pair) => [pair.sourceRelationId, pair.targetRelationId]);
    const relations = await manager.find(InternalTableRelation, { where: { id: In(relationIds) } });
    const relationById = new Map(relations.map((r) => [r.id, r]));

    const internalTables = await manager.find(InternalTable, {
      where: { id: In(pairs.map((pair) => pair.tableId)) },
    });
    const tableById = new Map(internalTables.map((t) => [t.id, t]));

    const warnings: TableBehindWarning[] = [];
    for (const { tableId, sourceRelationId, targetRelationId } of pairs) {
      const sourceRelation = relationById.get(sourceRelationId);
      const targetRelation = relationById.get(targetRelationId);
      if (!sourceRelation || !targetRelation) continue;

      const missing = await computeMissingMigrations(tableId, sourceRelation, targetRelation, manager);
      if (missing.length) {
        const table = tableById.get(tableId);
        let missingParents: InternalTable[] = [];
        try {
          if (table) {
            missingParents = await findUnpromotedReferences(
              organizationId,
              table,
              sourceRelation,
              targetRelation.environmentId,
              sourceRelation.branchId,
              manager,
              missing
            );
          }
        } catch (error) {
          // Best effort: the warning still says the table is behind, just without naming what it needs.
          this.logger.warn(`Could not look up the tables ${tableId} needs: ${error?.message ?? error}`);
        }
        warnings.push({
          tableId,
          tableName: table?.tableName ?? tableId,
          missingCount: missing.length,
          missingParents: missingParents.map((parent) => parent.tableName),
        });
      }
    }
    return warnings;
  }

  // Twin of checkModulesPromotableToEnvironment for embedded workflows.
  async checkWorkflowsPromotableToEnvironment(
    versionId: string,
    targetEnvironmentName: string,
    targetPriority: number,
    organizationId: string,
    manager: EntityManager
  ): Promise<void> {
    try {
      const defaultBranchId =
        (await this.gitSyncConfigsUtilService.getDetails(organizationId)).options.defaultBranch?.id ?? null;

      const refs = await resolveAllWorkflowRefsForVersion(manager, versionId, organizationId, defaultBranchId);
      if (refs.length === 0) return;

      const dataQueries = await manager.find(DataQuery, {
        where: { id: In(refs.map((r) => r.dataQueryId)) },
        select: ['id', 'options'],
      });
      const optionsByDataQueryId = new Map(dataQueries.map((dq) => [dq.id, dq.options]));

      const coRels = Array.from(new Set(refs.map((r) => r.workflowCoRel)));
      const workflowApps: { coRel: string; name: string }[] = await manager.query(
        `SELECT DISTINCT ON (a.co_relation_id) a.co_relation_id AS "coRel",
                COALESCE(a.name, (
                  SELECT av.app_name FROM app_versions av
                  WHERE av.app_id = a.id AND av.app_name IS NOT NULL
                  ORDER BY av.created_at DESC LIMIT 1
                )) AS "name"
         FROM apps a
         WHERE a.co_relation_id::text = ANY($1) AND a.type = $2 AND a.organization_id = $3
         ORDER BY a.co_relation_id, a.created_at ASC`,
        [coRels, APP_TYPES.WORKFLOW, organizationId]
      );
      const nameByCoRel = new Map(workflowApps.map((w) => [w.coRel, w.name]));

      type Offender = {
        name: string;
        kind: 'no-row' | 'unresolved-pin' | 'not-promoted' | 'draft-pinned';
        versionName?: string;
      };
      const offenders: Offender[] = [];
      const seenCoRel = new Set<string>();

      for (const ref of refs) {
        if (seenCoRel.has(ref.workflowCoRel)) continue;
        seenCoRel.add(ref.workflowCoRel);
        const name = nameByCoRel.get(ref.workflowCoRel) ?? 'unknown workflow';

        let resolved: { appId: string | null; appVersionId: string | null };
        try {
          resolved = await resolveWorkflowRef(
            manager,
            optionsByDataQueryId.get(ref.dataQueryId) ?? {},
            organizationId,
            defaultBranchId
          );
        } catch {
          offenders.push({ name, kind: 'unresolved-pin' });
          continue;
        }
        if (!resolved.appVersionId) {
          offenders.push({ name, kind: 'no-row' });
          continue;
        }

        const row = await manager
          .createQueryBuilder(AppVersion, 'av')
          .leftJoin('app_environments', 'e', 'e.id = av.current_environment_id')
          .select(['av.name AS "versionName"', 'av.status AS "status"', 'e.priority AS "envPriority"'])
          .where('av.id = :id', { id: resolved.appVersionId })
          .getRawOne<{ versionName: string; status: string; envPriority: number | null }>();

        // A draft pin reported as "not promoted" names a uuid and suggests a remedy that
        // cannot work, so classify it separately.
        if (row?.status === AppVersionStatus.DRAFT) {
          offenders.push({ name, kind: 'draft-pinned' });
        } else if (!row || row.envPriority === null || row.envPriority < targetPriority) {
          offenders.push({ name, kind: 'not-promoted', versionName: row?.versionName });
        }
      }

      if (offenders.length === 0) return;

      const formatEntry = (o: Offender) => {
        if (o.kind === 'no-row') return `Workflow "${o.name}" has no saved version. Save the workflow first.`;
        if (o.kind === 'unresolved-pin') return `Workflow "${o.name}" pin is invalid. Pin a saved version.`;
        if (o.kind === 'draft-pinned') return `Workflow "${o.name}" has a draft version pinned. Pin a saved version.`;
        return `Workflow "${o.name}" version "${o.versionName ?? 'unresolved'}" not promoted to ${targetEnvironmentName} yet.`;
      };
      const workflowList = offenders.map(formatEntry).join(' ');
      const message =
        offenders.length === 1
          ? `Promote blocked - ${formatEntry(offenders[0])}`
          : `Promote blocked - ${offenders.length} dependent workflows need attention. ${workflowList}`;
      const blockedDialog =
        offenders.every((o) => o.kind === 'not-promoted') && (await this.isWorkflowVersion(versionId, manager))
          ? {
              code: NESTED_WORKFLOW_PINS_BLOCKED,
              action: 'promote',
              environment: targetEnvironmentName,
              workflows: offenders.map(({ name, versionName }) => ({ name, versionName })),
            }
          : {};
      throw new BadRequestException({
        message: { error: message, details: workflowList, ...blockedDialog },
      });
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      this.logger.error('Failed to check workflow environment availability', error?.stack || error);
      throw new BadRequestException('Failed to validate workflow versions for promote');
    }
  }

  async deleteVersion(app: App, user: User, manager?: EntityManager): Promise<void> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const versionToDelete = app.appVersions[0];
      const versionId = versionToDelete.id;
      const resourceLabel =
        app.type === APP_TYPES.MODULE ? 'module' : app.type === APP_TYPES.WORKFLOW ? 'workflow' : 'app';

      // The current version can never be deleted, regardless of git state.
      if (app.currentVersionId === versionId) {
        throw new BadRequestException('You cannot delete a released version');
      }

      // For platform git sync apps, count only versions on the same branch so that
      // versions on other branches don't inflate the count and bypass the guard.
      // For all other apps (branchId=null), fall back to the original count across
      // all versions - behaviour is unchanged.
      const branchId = versionToDelete.branchId;
      const numVersions = branchId
        ? await manager.count(AppVersion, { where: { appId: app.id, branchId } })
        : await this.versionRepository.getCount(app.id);

      if (numVersions <= 1) {
        if (branchId) {
          const branch = await manager.findOne(WorkspaceBranch, { where: { id: branchId } });
          const branchName = branch?.name ?? 'this';
          throw new ForbiddenException(
            `${branchName} (Draft) version is the head of the ${branchName} branch and cannot be deleted`
          );
        }
        throw new ForbiddenException(`Cannot delete only version of ${resourceLabel}`);
      }

      // getDetails().isEnabled = git sync configured AND licensed. options.defaultBranch is always
      // resolved (every org has a default branch), even when git is off.
      const { isEnabled: isGitSyncEnabled, options } = await this.gitSyncConfigsUtilService.getDetails(
        app.organizationId
      );
      const defaultBranchId = options?.defaultBranch?.id ?? null;

      // An unsynced draft (never pushed to git) has no git footprint, so it can always be deleted —
      // skip the git-sync checks entirely.
      const isUnsyncedDraft = versionToDelete.status === AppVersionStatus.DRAFT && versionToDelete.isSynced === false;

      if (isGitSyncEnabled && !isUnsyncedDraft) {
        // Versions on a feature branch cannot be deleted from here — only default-branch versions.
        if (versionToDelete.branchId && defaultBranchId && versionToDelete.branchId !== defaultBranchId) {
          throw new ForbiddenException('Cannot delete a version on a feature branch');
        }

        // On the default branch, git sync needs a draft to push to. Block deleting the draft unless
        // another (non-branch) draft still exists for the app.
        if (versionToDelete.status === AppVersionStatus.DRAFT) {
          const otherDraftCount = await manager.count(AppVersion, {
            where: {
              appId: app.id,
              status: AppVersionStatus.DRAFT,
              versionType: Not(AppVersionType.BRANCH),
              id: Not(versionId),
            },
          });
          if (otherDraftCount === 0) {
            throw new ForbiddenException(
              `Cannot delete the last draft version of ${resourceLabel} while git sync is enabled`
            );
          }
        }
      } else if (!isGitSyncEnabled) {
        // Git off: only guard against removing the sole version of the app/module.
        const numVersions = await this.versionRepository.getCount(app.id);
        if (numVersions <= 1) {
          throw new ForbiddenException(`Cannot delete only version of ${resourceLabel}`);
        }
      }

      if (app.type === 'module') {
        await this.checkModuleVersionInUse(versionId, manager);
      }

      await this.cleanupQueryFolderData(manager, versionId);
      await this.versionRepository.deleteById(versionId, manager);
    }, manager);
  }

  async deleteVersionGit(app: App, version: AppVersion, manager?: EntityManager): Promise<void> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      if (app.currentVersionId && app.currentVersionId === version.id) {
        throw new BadRequestException('You cannot delete a released version');
      }
      if (app.type === 'module') {
        await this.checkModuleVersionInUse(version.id, manager);
      }

      await this.cleanupQueryFolderData(manager, version.id);
      await this.versionRepository.deleteById(version.id, manager);
    }, manager);
  }

  // DataQuery has CASCADE on AppVersion, but DataQueryFolder and
  // DataQueryFolderMapping do not — delete them explicitly to avoid orphans.
  private async cleanupQueryFolderData(manager: EntityManager, versionId: string): Promise<void> {
    const folders = await manager.find(DataQueryFolder, { where: { appVersionId: versionId } });
    const folderIds = folders.map((f) => f.id);
    const queries = await manager.find(DataQuery, { select: ['id'], where: { appVersionId: versionId } });
    const queryIds = queries.map((q) => q.id);
    const allChildIds = [...folderIds, ...queryIds];

    if (allChildIds.length > 0) {
      await manager.delete(DataQueryFolderMapping, { childId: In(allChildIds) });
    }
    if (folderIds.length > 0) {
      await manager.delete(DataQueryFolder, { appVersionId: versionId });
    }
  }
}
