import { App } from '@entities/app.entity';
import { AppVersion, AppVersionType } from '@entities/app_version.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { Page } from '@entities/page.entity';
import { Component } from '@entities/component.entity';
import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { SessionAppData } from './types';
import { WorkspaceAppsResponseDto } from '@modules/external-apis/dto';
import { isUUID } from 'class-validator';
import { APP_TYPES } from './constants';
import { skipAppEditingVersionHydration } from './subscribers/hydration-context';
import { appVersionOnBranch, appVersionOnDefaultBranch, nullBranchLast } from '@helpers/branch_scope.helper';

@Injectable()
export class AppsRepository extends Repository<App> {
  constructor(private dataSource: DataSource) {
    super(App, dataSource.createEntityManager());
  }

  /**
   * True if `parentAppId`'s CURRENT version contains a ModuleViewer component
   * that embeds the module identified by `moduleCoRelationId`. "Current" is
   * `app.current_version_id` if released, else the latest non-stub AppVersion
   * by updated_at — deliberately NOT excluding version_type='branch' rows:
   * in a git-sync-enabled workspace the app's only (or actively edited) row
   * IS a branch-type row, so excluding it here (as fetchModules' unrelated
   * editingVersion tier does, for a different need — matching a MODULE against
   * a specific consumer branch) would make a genuinely-current embed invisible.
   * A since-removed embed in a superseded version still no longer counts. The
   * requester's right to edit `parentAppId` at all is checked separately by
   * the caller.
   */
  async isModuleEmbeddedInApp(
    moduleCoRelationId: string,
    parentAppId: string,
    manager?: EntityManager
  ): Promise<boolean> {
    const m = manager ?? this.manager;
    const count = await m
      .createQueryBuilder(App, 'app')
      .innerJoin(AppVersion, 'app_version', 'app_version.app_id = app.id')
      .innerJoin(Page, 'page', 'page.app_version_id = app_version.id')
      .innerJoin(Component, 'component', 'component.page_id = page.id')
      .where('app.id = :parentAppId', { parentAppId })
      .andWhere('component.type = :componentType', { componentType: 'ModuleViewer' })
      .andWhere("component.properties::jsonb -> 'moduleAppId' ->> 'value' = :moduleCoRelationId", {
        moduleCoRelationId,
      })
      .andWhere(
        `app_version.id = COALESCE(
           app.current_version_id,
           (
             SELECT av.id FROM app_versions av
             WHERE av.app_id = app.id
               AND av.is_stub = false
             ORDER BY av.updated_at DESC
             LIMIT 1
           )
         )`
      )
      .getCount();
    return count > 0;
  }

  // defaultBranchId — the workspace's default-branch id, or null when git-sync is off.
  // Caller (service layer) computes this via GitSyncConfigsUtilService.getDetails to keep
  // this repository service-free.
  async findBySlug(
    slug: string,
    organizationId: string,
    defaultBranchId: string | null,
    branchId?: string
  ): Promise<App> {
    // Callers (e.g. createGitApp, findAppWithIdOrSlug, valid-app.guard) expect this
    // to return null/undefined on miss and throw only their own NotFoundException
    // upstream if appropriate. Don't throw from here.
    if (branchId) {
      // Explicit branch context: prefer a version whose slug lives on that branch.
      const version = await this.dataSource.getRepository(AppVersion).findOne({
        where: { slug, branchId },
        relations: ['app'],
      });
      if (version?.app && version.app.organizationId === organizationId) {
        const app = version.app;
        this.overlayMetadata(app, version);
        return app;
      }
      // Miss on a non-default branch is expected: app slugs are stored on the *default-branch*
      // app_versions rows (see below), so a feature branch's versions don't carry the slug. A
      // slug maps to exactly one app regardless of branch, so fall through to the default-branch
      // slug resolution rather than 404-ing feature-branch previews / deep links.
    }

    // App slug lives on the default-branch app_versions rows in all cases (git on or off —
    // every org has a default branch now). Match there; when git is on the is_synced=true
    // row sorts first. Some callers (e.g. private-app-auth.guard) don't resolve the default
    // branch themselves and pass null/undefined; resolve it here so the slug still matches
    // its default-branch row. Without this the query becomes `av.branch_id = NULL` and every
    // git-off app (whose rows live on the default branch) 404s.
    const resolvedDefaultBranchId = defaultBranchId ?? (await this.getDefaultBranchId(this.manager, organizationId));

    const resolvedVersion = await this.dataSource
      .getRepository(AppVersion)
      .createQueryBuilder('av')
      .innerJoinAndSelect('av.app', 'app')
      .where('av.slug = :slug', { slug })
      .andWhere(appVersionOnBranch('av', 'branchId'), { branchId: resolvedDefaultBranchId })
      .orderBy(nullBranchLast('av.branch_id'), 'ASC')
      .addOrderBy('av.is_synced', 'DESC')
      .addOrderBy('av.updated_at', 'DESC')
      // Every version row of the app matches; without LIMIT each loads its own App and runs
      // AppsSubscriber.afterLoad — one hydration per version row. av→app is many-to-one.
      .limit(1)
      .getOne();

    if (!resolvedVersion?.app || resolvedVersion.app.organizationId !== organizationId) {
      return null;
    }
    const app = resolvedVersion.app;
    this.overlayMetadata(app, resolvedVersion);
    return app;
  }

  async findAppBySlug(slug: string): Promise<App> {
    // Caller (apps/guards/app-auth.guard.ts) checks `if (!app)` and throws its
    // own NotFoundException — return null on miss instead of throwing here.
    // Every app type resolves via app_versions.slug (workflows included, as of
    // 1782300000000). This is a released-app resolution path (slug is the
    // public URL handle), so the slug match is exact / case-sensitive — the
    // trigger-level case-insensitive uniqueness already prevents same-LOWER(slug)
    // duplicates from being created.
    //
    // Slug uniqueness is enforced instance-wide on default-branch rows by
    // trg_app_versions_default_branch_slug_unique, so a default-branch slug resolves to
    // exactly one app across all workspaces. Dropping the org scope here is what enables
    // cross-workspace slug lookup (e.g. public app sharing where the requesting user is in a
    // different workspace than the app's owner). Every org has a default branch now, so the
    // slug always resolves on a default-branch row (is_synced=true sorts first when git on).
    const resolvedVersion = await this.dataSource
      .getRepository(AppVersion)
      .createQueryBuilder('av')
      .innerJoinAndSelect('av.app', 'app')
      .leftJoin(WorkspaceBranch, 'wb', 'wb.id = av.branch_id')
      .where('av.slug = :slug', { slug })
      .andWhere(appVersionOnDefaultBranch('av', 'wb'))
      .orderBy(nullBranchLast('av.branch_id'), 'ASC')
      .addOrderBy('av.is_synced', 'DESC')
      .addOrderBy('av.updated_at', 'DESC')
      // Every version row of the app matches; without LIMIT each loads its own App and runs
      // AppsSubscriber.afterLoad — one hydration per version row. av→app is many-to-one.
      .limit(1)
      .getOne();

    if (!resolvedVersion?.app) {
      return null;
    }

    const app = resolvedVersion.app;
    this.overlayMetadata(app, resolvedVersion);
    return app;
  }

  /**
   * Released, public front-end apps in a workspace: anyone can open them. Name, slug and the
   * public flag live on the app's versions, so each is read from the same default-branch row
   * findAppBySlug resolves; filtering on the flag afterwards keeps a stale non-canonical row
   * from deciding it.
   */
  async findPublicReleasedApps(
    organizationId: string
  ): Promise<{ id: string; name: string; slug: string; currentVersionId: string }[]> {
    const rows: { id: string; name: string; slug: string; currentVersionId: string; isPublic: boolean }[] =
      await this.dataSource
        .getRepository(AppVersion)
        .createQueryBuilder('av')
        .innerJoin('av.app', 'app')
        .leftJoin(WorkspaceBranch, 'wb', 'wb.id = av.branch_id')
        .distinctOn(['app.id'])
        .select('app.id', 'id')
        .addSelect('av.app_name', 'name')
        .addSelect('av.slug', 'slug')
        .addSelect('av.is_public', 'isPublic')
        .addSelect('app.current_version_id', 'currentVersionId')
        .where('app.organization_id = :organizationId', { organizationId })
        .andWhere('app.type = :type', { type: APP_TYPES.FRONT_END })
        .andWhere('app.current_version_id IS NOT NULL')
        .andWhere(appVersionOnDefaultBranch('av', 'wb'))
        .orderBy('app.id')
        .addOrderBy(nullBranchLast('av.branch_id'), 'ASC')
        .addOrderBy('av.is_synced', 'DESC')
        .addOrderBy('av.updated_at', 'DESC')
        .getRawMany();

    return rows.filter((row) => row.isPublic === true).map(({ isPublic: _isPublic, ...app }) => app);
  }

  async retrieveAppDataUsingSlug(slug: string): Promise<SessionAppData> {
    // Only plain app columns are read here, so skip AppsSubscriber.afterLoad: it would run once
    // per loaded App (one per matching version row), each holding extra pooled connections while
    // this query's connection is still checked out — enough to starve the pool for apps with
    // many versions.
    return skipAppEditingVersionHydration.run(true, async () => {
      // Resolve the app by its default-branch slug row (git on or off — every org has a
      // default branch). is_synced=true sorts first when git is on. Every version row of the
      // app carries the slug; only the first is used. av→app is many-to-one, so LIMIT is safe.
      const resolved = await this.dataSource
        .getRepository(AppVersion)
        .createQueryBuilder('av')
        .innerJoinAndSelect('av.app', 'app')
        .leftJoin(WorkspaceBranch, 'wb', 'wb.id = av.branch_id')
        .where('av.slug = :slug', { slug })
        .andWhere(appVersionOnDefaultBranch('av', 'wb'))
        .orderBy(nullBranchLast('av.branch_id'), 'ASC')
        .addOrderBy('av.is_synced', 'DESC')
        .addOrderBy('av.updated_at', 'DESC')
        .limit(1)
        .getOne();

      if (resolved?.app) {
        return {
          organizationId: resolved.app.organizationId,
          isPublic: resolved.isPublic ?? resolved.app.isPublic,
          isReleased: !!resolved.app.currentVersionId,
        };
      }

      // Fallback to apps table (for workflows)
      let app: App;
      try {
        app = await this.findOneOrFail({ where: { slug } });
      } catch {
        app = await this.findOne({ where: { slug } });
      }

      return {
        organizationId: app?.organizationId,
        isPublic: app?.isPublic,
        isReleased: app?.currentVersionId ? true : false,
      };
    });
  }

  // defaultBranchId — caller-supplied; null when git-sync is off. See findBySlug.
  async findByAppName(
    name: string,
    organizationId: string,
    defaultBranchId: string | null,
    versionId?: string
  ): Promise<App> {
    // app_name lives on the default-branch version rows; match there (is_synced=true first).
    const resolved = await this.dataSource
      .getRepository(AppVersion)
      .createQueryBuilder('av')
      .innerJoinAndSelect('av.app', 'app')
      .where('av.app_name = :name', { name })
      .andWhere('av.version_type = :versionType', { versionType: AppVersionType.VERSION })
      .andWhere(appVersionOnBranch('av', 'branchId'), { branchId: defaultBranchId })
      .andWhere('app.organization_id = :organizationId', { organizationId })
      .orderBy(nullBranchLast('av.branch_id'), 'ASC')
      .addOrderBy('av.is_synced', 'DESC')
      .addOrderBy('av.updated_at', 'DESC')
      // Every version row of the app matches; without LIMIT each loads its own App and runs
      // AppsSubscriber.afterLoad — one hydration per version row. av→app is many-to-one.
      .limit(1)
      .getOne();

    if (resolved?.app) {
      const app = resolved.app;
      this.overlayMetadata(app, resolved);
      return app;
    }

    // Fallback to apps table (for workflows — they keep name on apps.*)
    const versionCondition = versionId ? { appVersions: { id: versionId } } : {};
    return this.findOne({
      ...(versionId ? { relations: ['appVersions'] } : {}),
      where: { name, organizationId, ...versionCondition },
    });
  }

  async findOneById(id: string, branchId?: string): Promise<App> {
    const app = await this.findOne({ where: { id } });
    if (app) {
      const version = await this.resolveMetadataVersion(this.manager, app, { branchId });
      this.overlayMetadata(app, version);
    }
    return app;
  }

  async findById(id: string, organizationId: string, versionId?: string, branchId?: string): Promise<App> {
    const versionCondition = versionId ? { appVersions: { id: versionId } } : {};
    const baseWhere = { id, ...versionCondition };
    const where = organizationId ? { ...baseWhere, organizationId } : baseWhere;

    const app = await this.findOne({
      ...(versionId ? { relations: ['appVersions'] } : {}),
      where,
    });

    if (app) {
      const version = await this.resolveMetadataVersion(this.manager, app, { branchId });
      this.overlayMetadata(app, version);
    }
    return app;
  }

  // Bulk deletion uses app columns for authorization and branch metadata for the audit log.
  // Skip the subscriber's per-app editingVersion lookup, which the delete path doesn't read.
  async findForBulkDelete(ids: string[], organizationId: string, branchId?: string): Promise<Map<string, App>> {
    if (!ids.length) return new Map();
    const apps = await skipAppEditingVersionHydration.run(true, () =>
      this.createQueryBuilder('app')
        .where('app.organization_id = :organizationId', { organizationId })
        .andWhere('app.id = ANY(:ids::uuid[])', { ids })
        .getMany()
    );
    const byId = new Map(apps.map((app) => [app.id, app]));
    if (!byId.size) return byId;
    const targetBranchId = branchId ?? (await this.getDefaultBranchId(this.manager, organizationId));
    const versions = await this.metadataVersions(this.manager, targetBranchId)
      .select(['av.id', 'av.appId', 'av.appName', 'av.slug', 'av.icon', 'av.isPublic', 'av.workflowEnabled'])
      .distinctOn(['av.app_id'])
      .andWhere('av.app_id = ANY(:ids::uuid[])', { ids: [...byId.keys()] })
      .getMany();
    for (const version of versions) this.overlayMetadata(byId.get(version.appId), version);
    return byId;
  }

  async findByDataQuery(dataQueryId: string, organizationId?: string, versionId?: string): Promise<App> {
    const app = await this.findOne({
      relations: ['appVersions', 'appVersions.dataQueries'],
      where: {
        ...(organizationId ? { organizationId } : {}),
        appVersions: { dataQueries: { id: dataQueryId }, ...(versionId ? { id: versionId } : {}) },
      },
    });

    if (app) {
      // resolveMetadataVersion no longer takes versionId — routes by git-sync state
      // (default branch DRAFT row, or any-row when git is off).
      const version = await this.resolveMetadataVersion(this.manager, app);
      this.overlayMetadata(app, version);
    }
    return app;
  }

  // defaultBranchId — caller-supplied; null when git-sync is off. Ignored when branchId
  // is given (branchId pins the metadata source).
  async findAllOrganizationApps(
    organizationId: string,
    defaultBranchId: string | null,
    branchId?: string
  ): Promise<WorkspaceAppsResponseDto[]> {
    const qb = this.createQueryBuilder('app')
      .select([
        'app.id AS id',
        'app.created_at AS "createdAt"',
        'app.organization_id AS "organizationId"',
        'version.id AS "versionId"',
        'version.name AS "versionName"',
        'version.created_at AS "versionCreatedAt"',
      ])
      .leftJoin('app_versions', 'version', 'version.app_id = app.id')
      .where('app.organizationId = :organizationId', { organizationId });

    // Source resolution for the per-app metadata join (av_meta):
    //   - branchId supplied:        most recent row on that exact branch
    //   - no branchId, git enabled: most recent row on the workspace's default branch
    //   - no branchId, git off:     most recent VERSION-type row under the app (any branch_id)
    // Workflows COALESCE through to apps.* since they don't carry metadata on versions.
    if (branchId) {
      qb.addSelect('av_meta.app_name AS name')
        .addSelect('av_meta.slug AS slug')
        .addSelect('av_meta.icon AS icon')
        .addSelect('av_meta.is_public AS "isPublic"')
        .innerJoin(
          'app_versions',
          'av_meta',
          `av_meta.app_id = app.id AND av_meta.id = (
            SELECT av_inner.id FROM app_versions av_inner
            WHERE av_inner.app_id = app.id AND ${appVersionOnBranch('av_inner', 'branchId')}
            ORDER BY ${nullBranchLast('av_inner.branch_id')}, av_inner.updated_at DESC
            LIMIT 1
          )`,
          { branchId }
        );
    } else {
      qb.addSelect(`COALESCE(av_meta.app_name, app.name) AS name`)
        .addSelect(`COALESCE(av_meta.slug, app.slug) AS slug`)
        .addSelect(`COALESCE(av_meta.icon, app.icon) AS icon`)
        .addSelect(`COALESCE(av_meta.is_public, app.is_public) AS "isPublic"`);

      // Default (no explicit branch): metadata from the canonical default-branch DRAFT
      // version row. is_synced=true sorts first (the authoritative row when git is on);
      // git-off falls back to the latest such row. COALESCE handles workflows (apps.*).
      qb.leftJoin(
        'app_versions',
        'av_meta',
        `av_meta.app_id = app.id
           AND av_meta.id = (
             SELECT av_inner.id FROM app_versions av_inner
             WHERE av_inner.app_id = app.id AND ${appVersionOnBranch('av_inner', 'defaultBranchId')}
               AND av_inner.version_type = 'version' AND av_inner.status = 'DRAFT' AND av_inner.is_stub = false
             ORDER BY ${nullBranchLast('av_inner.branch_id')}, av_inner.is_synced DESC, av_inner.updated_at DESC
             LIMIT 1
           )`,
        { defaultBranchId }
      );
    }

    return await qb.orderBy('app.created_At', 'ASC').addOrderBy('version.created_at', 'ASC').getRawMany();
  }

  // Lists every module in a workspace with branch-aware metadata overlay.
  //   - git enabled (workspace has a default branch) → metadata from the default branch row
  //   - git off                                      → metadata from any VERSION-type row
  // No branchId parameter: modules are workspace-wide listings, not branch-scoped lookups.
  // defaultBranchId — caller-supplied; null when git-sync is off.
  async findAllOrganizationModules(
    organizationId: string,
    defaultBranchId: string | null
  ): Promise<
    { id: string; name: string; icon: string; slug: string; isPublic: boolean; createdAt: Date; updatedAt: Date }[]
  > {
    const qb = this.createQueryBuilder('app')
      .select(['app.id AS id', 'app.created_at AS "createdAt"', 'app.updated_at AS "updatedAt"'])
      .addSelect('COALESCE(av_meta.app_name, app.name) AS name')
      .addSelect('COALESCE(av_meta.slug, app.slug) AS slug')
      .addSelect('COALESCE(av_meta.icon, app.icon) AS icon')
      .addSelect('COALESCE(av_meta.is_public, app.is_public) AS "isPublic"')
      .where('app.organizationId = :organizationId', { organizationId })
      .andWhere('app.type = :type', { type: APP_TYPES.MODULE });

    // Metadata from the canonical default-branch DRAFT version row (is_synced=true first;
    // git-off falls back to the latest such row). COALESCE handles workflows (apps.*).
    qb.leftJoin(
      'app_versions',
      'av_meta',
      `av_meta.app_id = app.id
         AND av_meta.id = (
           SELECT av_inner.id FROM app_versions av_inner
           WHERE av_inner.app_id = app.id AND ${appVersionOnBranch('av_inner', 'defaultBranchId')}
             AND av_inner.version_type = 'version' AND av_inner.status = 'DRAFT' AND av_inner.is_stub = false
           ORDER BY ${nullBranchLast('av_inner.branch_id')}, av_inner.is_synced DESC, av_inner.updated_at DESC
           LIMIT 1
         )`,
      { defaultBranchId }
    );

    return await qb.orderBy('app.updated_at', 'DESC').getRawMany();
  }
  async findAllOrganizationWorkflows(
    organizationId: string,
    workflowIds?: string[],
    activeBranchId?: string
  ): Promise<{ id: string; name: string; co_relation_id: string }[]> {
    if (workflowIds && !workflowIds.length) return [];

    const qb = await this.canonicalAppNamesQuery(organizationId);
    if (activeBranchId) {
      // On a feature branch the branch's own name wins over the default branch's.
      qb.select(['app.id AS id'])
        .addSelect('COALESCE(av_branch.app_name, av_meta.app_name, app.name) AS name')
        .innerJoin(
          'app_versions',
          'av_branch',
          `av_branch.app_id = app.id AND av_branch.branch_id = :activeBranchId
             AND av_branch.id = (
               SELECT av_pick.id FROM app_versions av_pick
               WHERE av_pick.app_id = app.id AND av_pick.branch_id = :activeBranchId
               ORDER BY av_pick.is_stub ASC, av_pick.updated_at DESC
               LIMIT 1
             )`,
          { activeBranchId }
        );
    }
    qb.addSelect('app.co_relation_id AS co_relation_id').andWhere('app.type = :type', { type: APP_TYPES.WORKFLOW });
    if (workflowIds) {
      qb.andWhere('app.id IN (:...workflowIds)', { workflowIds });
    }
    return await qb.orderBy('app.created_at', 'ASC').getRawMany();
  }

  async findOrganizationAppNames(
    organizationId: string,
    appIds: string[]
  ): Promise<{ id: string; name: string; type: string }[]> {
    if (!appIds.length) return [];

    const qb = await this.canonicalAppNamesQuery(organizationId);
    return await qb.addSelect('app.type AS type').andWhere('app.id IN (:...appIds)', { appIds }).getRawMany();
  }

  // Apps, modules and workflows with a Workflow query calling this workflow, in any version.
  async findWorkflowConsumers(
    organizationId: string,
    workflowId: string,
    branchId?: string
  ): Promise<{ id: string; name: string; type: string }[]> {
    // Queries store the workflow's co_relation_id (git identity); older ones its id. Match both, as
    // resolveWorkflowRef does at run time, under either option key readWorkflowQueryRefs reads.
    const workflow = await this.manager.findOne(App, {
      where: { id: workflowId, organizationId },
      select: ['id', 'co_relation_id'],
    });
    const refs = [workflowId, workflow?.co_relation_id].filter(Boolean);
    const qb = await this.canonicalAppNamesQuery(organizationId);
    if (branchId) {
      qb.select(['app.id AS id'])
        .addSelect('COALESCE(av_branch.app_name, av_meta.app_name, app.name) AS name')
        .innerJoin(
          'app_versions',
          'av_branch',
          `av_branch.app_id = app.id AND ${appVersionOnBranch('av_branch', 'activeBranchId')}
             AND av_branch.id = (
               SELECT av_pick.id FROM app_versions av_pick
               WHERE av_pick.app_id = app.id AND ${appVersionOnBranch('av_pick', 'activeBranchId')}
               ORDER BY ${nullBranchLast('av_pick.branch_id')}, av_pick.is_stub ASC, av_pick.updated_at DESC
               LIMIT 1
             )`,
          { activeBranchId: branchId }
        );
    }
    return await qb
      .addSelect('app.type AS type')
      .andWhere('app.id != :workflowId', { workflowId })
      .andWhere(
        `EXISTS (
          SELECT 1 FROM data_queries dq
          JOIN data_sources ds ON ds.id = dq.data_source_id
          JOIN app_versions av ON av.id = dq.app_version_id
          WHERE av.app_id = app.id
            AND ds.kind = 'workflows'
            AND COALESCE(dq.options::jsonb ->> 'operation', 'execute') = 'execute'
            AND COALESCE(dq.options::jsonb ->> 'workflowId', dq.options::jsonb ->> 'workflow_id') IN (:...workflowRefs)
        )`,
        // Separate binding: a shared one is typed uuid and fails against JSON text.
        { workflowRefs: refs }
      )
      .orderBy(
        branchId ? 'COALESCE(av_branch.app_name, av_meta.app_name, app.name)' : 'COALESCE(av_meta.app_name, app.name)',
        'ASC'
      )
      .getRawMany();
  }

  // apps.name is NULL; the name lives on app_versions.app_name.
  private async canonicalAppNamesQuery(organizationId: string) {
    const defaultBranchId = await this.getDefaultBranchId(this.manager, organizationId);
    return this.createQueryBuilder('app')
      .select(['app.id AS id'])
      .addSelect('COALESCE(av_meta.app_name, app.name) AS name')
      .where('app.organizationId = :organizationId', { organizationId })
      .leftJoin(
        'app_versions',
        'av_meta',
        `av_meta.app_id = app.id AND ${appVersionOnBranch('av_meta', 'defaultBranchId')}
           AND av_meta.version_type = 'version' AND av_meta.is_stub = false
           AND av_meta.id = (
             SELECT av_inner.id FROM app_versions av_inner
             WHERE av_inner.app_id = app.id AND ${appVersionOnBranch('av_inner', 'defaultBranchId')}
               AND av_inner.version_type = 'version' AND av_inner.is_stub = false
             ORDER BY ${nullBranchLast('av_inner.branch_id')}, av_inner.is_synced DESC, av_inner.updated_at DESC
             LIMIT 1
           )`,
        { defaultBranchId }
      );
  }

  /**
   * Replaces each workflow's `name` with its canonical name from `findAllOrganizationWorkflows`.
   * For callers that joined `apps` directly: `apps.name` is NULL for every workflow created
   * since the name moved onto `app_versions.app_name`, so a raw join shows no name at all.
   * One query for the whole batch.
   */
  async overlayWorkflowNames(organizationId: string, apps: App[]): Promise<void> {
    const ids = [...new Set(apps.map((app) => app.id))];
    const names = new Map(
      (await this.findAllOrganizationWorkflows(organizationId, ids)).map((workflow) => [workflow.id, workflow.name])
    );
    for (const app of apps) {
      if (names.has(app.id)) app.name = names.get(app.id);
    }
  }

  async findByAppId(appId: string, manager?: EntityManager): Promise<App> {
    const mgr = manager ?? this.manager;
    const app = await mgr.findOne(App, {
      where: { id: appId },
      relations: ['appVersions'],
    });
    if (app) {
      const version = await this.resolveMetadataVersion(mgr, app);
      this.overlayMetadata(app, version);
    }
    return app;
  }

  async findByIdOrSlug(idOrSlug: string): Promise<App | null> {
    const manager = this.manager;
    if (isUUID(idOrSlug)) {
      const app = await manager.findOne(App, {
        where: { id: idOrSlug },
        relations: ['appVersions'],
      });
      if (app) {
        const version = await this.resolveMetadataVersion(manager, app);
        this.overlayMetadata(app, version);
        return app;
      }
    }

    // Slug path: resolve through app_versions.slug. Load app.appVersions in the
    // same join so callers reading app.appVersions (e.g. external-api
    // autoDeployApp) get a shape consistent with the UUID/workflow paths — no
    // separate re-fetch. The av.slug filter only narrows the matched version
    // row; app.appVersions still hydrates the app's full version collection.
    const resolved = await manager
      .getRepository(AppVersion)
      .createQueryBuilder('av')
      .innerJoinAndSelect('av.app', 'app')
      .leftJoinAndSelect('app.appVersions', 'appVersions')
      .leftJoin(WorkspaceBranch, 'wb', 'wb.id = av.branch_id')
      .where('av.slug = :slug', { slug: idOrSlug })
      .andWhere(appVersionOnDefaultBranch('av', 'wb'))
      .orderBy(nullBranchLast('av.branch_id'), 'ASC')
      .addOrderBy('av.is_synced', 'DESC')
      .addOrderBy('av.updated_at', 'DESC')
      .getOne();

    if (resolved?.app) {
      const app = resolved.app;
      this.overlayMetadata(app, resolved);
      return app;
    }

    // No app_versions row matched this slug for any type.
    return null;
  }

  // ----- helpers ---------------------------------------------------------

  // Returns the workspace's default branch id, or null when git-sync is off.
  private async getDefaultBranchId(manager: EntityManager, organizationId: string): Promise<string | null> {
    if (!organizationId) return null;
    const branch = await manager.findOne(WorkspaceBranch, {
      where: { organizationId, isDefault: true },
      select: ['id'],
    });
    return branch?.id ?? null;
  }

  // Picks the app_version row whose metadata should be overlaid onto `app`.
  //
  // App identity (app_name / slug / icon / is_public) is now an instance-level,
  // default-branch concept: the canonical row is the non-stub DRAFT version_type='version'
  // row on the org's DEFAULT branch. When git sync is ON exactly one such row carries
  // is_synced=true (the authoritative row); ORDER BY is_synced DESC picks it, and when
  // git is off it falls back to the latest such row. This mirrors the DB metadata trigger's
  // own canonical-row selection (sync_published_app_version_metadata_from_draft), so code and
  // trigger agree. branchId is intentionally ignored — meta is always the default-branch row
  // even while editing a feature branch.
  private async resolveMetadataVersion(
    manager: EntityManager,
    app: App,
    options: { branchId?: string } = {}
  ): Promise<AppVersion | null> {
    const { branchId } = options;
    // A branch in scope → that branch's row carries the metadata for the view. Otherwise
    // the default branch, where every non-stub row carries the same app_name/slug/icon/
    // is_public (propagation triggers). Read from any non-stub row — no version_type /
    // status / git-on-off branching; is_synced sorts the canonical row first.
    const targetBranchId = branchId ?? (await this.getDefaultBranchId(manager, app.organizationId));

    return this.metadataVersions(manager, targetBranchId).andWhere('av.app_id = :appId', { appId: app.id }).getOne();
  }

  private metadataVersions(manager: EntityManager, branchId: string | null) {
    return manager
      .getRepository(AppVersion)
      .createQueryBuilder('av')
      .where(appVersionOnBranch('av', 'branchId'), { branchId })
      .andWhere('av.is_stub = false')
      .orderBy('av.app_id', 'ASC')
      .addOrderBy(nullBranchLast('av.branch_id'), 'ASC')
      .addOrderBy('av.is_synced', 'DESC')
      .addOrderBy('av.updated_at', 'DESC');
  }

  private overlayMetadata(app: App, version: AppVersion | null): void {
    if (!version) return;
    app.name = version.appName ?? app.name;
    app.slug = version.slug ?? app.slug;
    app.icon = version.icon ?? app.icon;
    app.isPublic = version.isPublic ?? app.isPublic;
    app.workflowEnabled = version.workflowEnabled ?? app.workflowEnabled;
  }
}
