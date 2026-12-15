import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { User } from '@entities/user.entity';
import { App } from '@entities/app.entity';
import { AppVersion, AppVersionStatus } from '@entities/app_version.entity';
import { DataQuery } from '@entities/data_query.entity';
import { DataQueryFolder } from '@entities/data_query_folder.entity';
import { DataQueryFolderMapping } from '@entities/data_query_folder_mapping.entity';
import { CustomTemplate, CUSTOM_TEMPLATE_VISIBILITY } from '@entities/custom_template.entity';
import { CustomTemplateDefinition } from '@entities/custom_template_definition.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import { getTooljetEdition, isSuperAdmin, isVersionGreaterThan } from '@helpers/utils.helper';
import { MODULES } from '@modules/app/constants/modules';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { ImportExportResourcesService } from '@modules/import-export-resources/service';
import { InternalTableRepository } from '@modules/tooljet-db/repository';
import { TemplatesService } from '@modules/templates/service';
import { CodeModeSourceService } from '@modules/code-mode-source/service';
import { CreateAppFromCustomTemplateDto, CreateCustomTemplateDto, UpdateCustomTemplateDto } from './dto';
import { buildMetadata, CustomTemplateBundle, findSecretWarnings, toHandle } from './template-metadata';

export type TemplateMentionSource = 'builtin' | 'workspace' | 'instance';
interface ResolvedTemplate {
  id: string;
  name: string;
  buildMode: 'visual' | 'code';
}

export interface CustomTemplateRow extends CustomTemplate {
  createdByName: string | null;
  canManage: boolean;
}

interface Roles {
  isWorkspaceAdmin: boolean;
  superAdmin: boolean;
}

@Injectable()
export class CustomTemplatesService {
  constructor(
    protected readonly abilityService: AbilityService,
    protected readonly importExportResourcesService: ImportExportResourcesService,
    protected readonly internalTableRepository: InternalTableRepository,
    protected readonly templatesService: TemplatesService,
    @Optional() @Inject(CodeModeSourceService) protected readonly codeModeSourceService?: CodeModeSourceService
  ) {}

  // A version with stored code is Code mode whatever its app row says, so the row alone is not the build mode
  private buildModeOf(app: App, versionId: string): Promise<'visual' | 'code'> {
    return (this.codeModeSourceService ?? new CodeModeSourceService()).effectiveBuildMode(app, versionId);
  }

  /** Workspace templates of the caller's workspace plus every instance template. Never loads definitions. */
  async list(user: User): Promise<CustomTemplateRow[]> {
    const roles = await this.getRoles(user);
    const rows = await dbTransactionWrap((manager: EntityManager) =>
      manager
        .createQueryBuilder(CustomTemplate, 'template')
        .leftJoinAndMapOne('template.creator', User, 'creator', 'creator.id = template.createdBy')
        .where(
          '(template.visibility = :instance OR (template.visibility = :workspace AND template.organizationId = :organizationId))',
          {
            // Cloud hosts many customers on one instance, so nothing is shared across workspaces there
            instance: this.isInstanceScopeEnabled() ? CUSTOM_TEMPLATE_VISIBILITY.INSTANCE : null,
            workspace: CUSTOM_TEMPLATE_VISIBILITY.WORKSPACE,
            organizationId: user.organizationId,
          }
        )
        .orderBy('template.name', 'ASC')
        .getMany()
    );

    return rows.map((template) => this.toRow(template, user, roles));
  }

  async create(user: User, dto: CreateCustomTemplateDto): Promise<{ template: CustomTemplateRow; warnings: string[] }> {
    const roles = await this.getRoles(user);
    if (dto.visibility === CUSTOM_TEMPLATE_VISIBILITY.INSTANCE) {
      if (!this.isInstanceScopeEnabled()) throw new ForbiddenException('Instance templates are not available on Cloud');
      if (!roles.superAdmin) throw new ForbiddenException('Only a super admin can create an instance template');
    }

    const { bundle, tooljetVersion, buildMode } = await this.exportBundle(
      user,
      roles,
      dto.app_id,
      dto.version_id,
      dto.include_tjdb_schema
    );

    const template = await dbTransactionWrap(async (manager: EntityManager) => {
      const created = await manager.save(
        manager.create(CustomTemplate, {
          name: dto.name,
          handle: await this.uniqueHandle(manager, user, dto.visibility, dto.name),
          description: dto.description ?? null,
          category: dto.category ?? null,
          visibility: dto.visibility,
          organizationId: user.organizationId,
          createdBy: user.id,
          updatedBy: user.id,
          sourceAppId: dto.app_id,
          sourceVersionId: dto.version_id,
          tooljetVersion,
          metadata: { ...buildMetadata(bundle), buildMode },
        })
      );
      await manager.save(
        manager.create(CustomTemplateDefinition, {
          templateId: created.id,
          definition: bundle as Record<string, unknown>,
        })
      );
      return created;
    });

    return { template: this.toRow(template, user, roles), warnings: findSecretWarnings(bundle) };
  }

  /** Replaces the stored copy. Apps already created from the template are not touched. */
  async update(
    user: User,
    id: string,
    dto: UpdateCustomTemplateDto
  ): Promise<{ template: CustomTemplateRow; warnings: string[] }> {
    const roles = await this.getRoles(user);
    const existing = await this.getManageable(user, id, roles);
    const { bundle, tooljetVersion, buildMode } = await this.exportBundle(
      user,
      roles,
      dto.app_id,
      dto.version_id,
      dto.include_tjdb_schema
    );

    const template = await dbTransactionWrap(async (manager: EntityManager) => {
      await manager.update(CustomTemplate, existing.id, {
        name: dto.name ?? existing.name,
        description: dto.description ?? existing.description,
        category: dto.category ?? existing.category,
        sourceAppId: dto.app_id,
        sourceVersionId: dto.version_id,
        tooljetVersion,
        metadata: { ...buildMetadata(bundle), buildMode },
        updatedBy: user.id,
        updatedAt: new Date(),
      });
      await manager.update(
        CustomTemplateDefinition,
        { templateId: existing.id },
        { definition: bundle as Record<string, unknown> }
      );
      return manager.findOneOrFail(CustomTemplate, { where: { id: existing.id } });
    });

    return { template: this.toRow(template, user, roles), warnings: findSecretWarnings(bundle) };
  }

  async delete(user: User, id: string): Promise<void> {
    const roles = await this.getRoles(user);
    const existing = await this.getManageable(user, id, roles);
    await dbTransactionWrap((manager: EntityManager) => manager.delete(CustomTemplate, { id: existing.id }));
  }

  /** Creates an app in the caller's workspace from a copy of the stored definition. */
  async createApp(user: User, id: string, dto: CreateAppFromCustomTemplateDto) {
    const definition = await this.loadDefinition(user, id);
    return this.templatesService.performFromDefinition(
      user,
      definition,
      dto.appName,
      dto.dependentPlugins ?? [],
      !!dto.shouldAutoImportPlugin
    );
  }

  /** Name, real scope and build mode of a template the caller may use. NotFound for anything they cannot see. */
  private async resolveTemplate(user: User, id: string, source: TemplateMentionSource): Promise<ResolvedTemplate> {
    if (source === 'builtin') {
      // Built-in templates are all visual; findManifest also refuses an id that is not a known template
      return { id, name: this.templatesService.findManifest(id).name, buildMode: 'visual' };
    }
    const template = await this.getVisible(user, id);
    return {
      id: template.id,
      name: template.name,
      buildMode: template.metadata?.buildMode === 'code' ? 'code' : 'visual',
    };
  }

  /**
   * How a template lands on an existing app. A git-synced app keeps one draft per branch, so there the template
   * replaces the draft in place; everywhere else it becomes a new draft version beside the existing ones.
   */
  async getApplyMode(user: User): Promise<'new_version' | 'replace_draft'> {
    return (await this.templatesService.isGitSyncEnabled(user.organizationId)) ? 'replace_draft' : 'new_version';
  }

  /**
   * Applies the template to an existing app and returns the version that now holds it. Needs edit access and a
   * template of the same build mode. When the mode is `replace_draft` the draft's content is lost, so the caller
   * must pass `confirmReplace` after the user has agreed; nothing is changed otherwise.
   */
  async applyToApp(
    user: User,
    id: string,
    source: TemplateMentionSource,
    appId: string,
    versionId: string,
    confirmReplace = false
  ): Promise<{ appId: string; versionId: string; mode: 'new_version' | 'replace_draft' }> {
    const roles = await this.getRoles(user);
    const app = await this.assertCanEditApp(user, roles, appId, versionId);
    const mention = await this.resolveTemplate(user, id, source);
    const appBuildMode = await this.buildModeOf(app, versionId);
    if (mention.buildMode !== appBuildMode) {
      throw new BadRequestException(
        `A ${mention.buildMode} mode template cannot be applied to a ${appBuildMode} mode app`
      );
    }
    // Same rule as any edit of the version: a plan-locked workspace is read-only, and under multi-branch git sync a
    // synced draft on the default branch can only change through a feature branch
    const target = await dbTransactionWrap((manager: EntityManager) =>
      manager.findOneOrFail(AppVersion, { where: { id: versionId, appId } })
    );
    await this.templatesService.assertGitSyncAllowsEdit(user.organizationId, target);
    const mode = await this.getApplyMode(user);
    if (mode === 'replace_draft' && !confirmReplace) {
      throw new ConflictException('Applying this template replaces the current draft; confirmation is required');
    }

    const definition =
      source === 'builtin' ? this.templatesService.findTemplateDefinition(id) : await this.loadDefinition(user, id);

    const createdVersionId = await dbTransactionWrap(async (manager: EntityManager) => {
      const sourceVersion = await manager.findOneOrFail(AppVersion, { where: { id: versionId, appId } });
      if (mode === 'replace_draft' && sourceVersion.status !== AppVersionStatus.DRAFT) {
        throw new BadRequestException('Only a draft can be replaced by a template');
      }
      const { definition: forNewVersion, newVersionId } = this.asNewVersionOf(definition, mention.name, sourceVersion);
      // One draft per branch is enforced on synced drafts, so the old one goes before the import. Both run in this
      // transaction: a failed import restores the draft. ToolJet Database tables the import already created stay.
      if (mode === 'replace_draft') await this.deleteVersion(manager, versionId);

      await this.templatesService.performFromDefinition(
        user,
        forNewVersion,
        mention.name,
        [],
        false,
        source === 'builtin' ? id : undefined,
        appId,
        manager
      );
      // The importer keeps the bundle's version id as co_relation_id; the name can be rewritten (feature branches)
      const created = await manager.findOneOrFail(AppVersion, { where: { appId, co_relation_id: newVersionId } });
      if (mode === 'replace_draft') {
        // The draft keeps its identity (name, git identity, branch, sync state); only its content is new
        await manager.update(
          AppVersion,
          { id: created.id },
          {
            name: sourceVersion.name,
            co_relation_id: sourceVersion.co_relation_id,
            branchId: sourceVersion.branchId,
            versionType: sourceVersion.versionType,
            isSynced: sourceVersion.isSynced,
            gitTreeSha: null,
          }
        );
      }
      return created.id;
    });
    return { appId, versionId: createdVersionId, mode };
  }

  // Query folders and their mappings do not cascade from the version, so they go first
  private async deleteVersion(manager: EntityManager, versionId: string): Promise<void> {
    const folders = await manager.find(DataQueryFolder, { where: { appVersionId: versionId } });
    const queries = await manager.find(DataQuery, { select: ['id'], where: { appVersionId: versionId } });
    const childIds = [...folders.map((f) => f.id), ...queries.map((q) => q.id)];
    if (childIds.length) await manager.delete(DataQueryFolderMapping, { childId: In(childIds) });
    if (folders.length) await manager.delete(DataQueryFolder, { appVersionId: versionId });
    await manager.delete(AppVersion, { id: versionId });
  }

  /**
   * Rewrites a bundle so importing it adds one draft version that fits the target app: a name nobody uses yet, the
   * app's own name, slug and icon (every version of an app carries the same), and ids no other version shares.
   */
  private asNewVersionOf(definition: Record<string, any>, templateName: string, sourceVersion: AppVersion) {
    const appV2 = definition.app?.[0]?.definition?.appV2;
    if (appV2?.appVersions?.length !== 1) throw new BadRequestException('Template has no single version to apply');

    const versionName = `${templateName.slice(0, 80)} ${uuidv4().slice(0, 8)}`;
    // Ids are rewritten everywhere they appear (pages, components and queries point at their version)
    const oldVersionId = appV2.appVersions[0].id;
    const newVersionId = uuidv4();
    const rewritten = JSON.parse(JSON.stringify(definition).split(oldVersionId).join(newVersionId));
    const [version] = rewritten.app[0].definition.appV2.appVersions;
    Object.assign(version, {
      name: versionName,
      status: 'DRAFT',
      slug: sourceVersion.slug,
      appName: sourceVersion.appName,
      icon: sourceVersion.icon,
      isPublic: sourceVersion.isPublic,
    });
    return { definition: rewritten, newVersionId };
  }

  async getDefaultAppName(user: User, id: string, branchId?: string): Promise<string> {
    const template = await this.getVisible(user, id);
    return this.templatesService.nextFreeAppName(user, template.name, branchId);
  }

  async findDependentPlugins(user: User, id: string) {
    return this.templatesService.findDependentPluginsInDefinition(await this.loadDefinition(user, id));
  }

  private async getVisible(user: User, id: string): Promise<CustomTemplate> {
    const template = await dbTransactionWrap((manager: EntityManager) =>
      manager.findOne(CustomTemplate, { where: { id } })
    );
    const visible =
      template &&
      (template.visibility === CUSTOM_TEMPLATE_VISIBILITY.INSTANCE
        ? this.isInstanceScopeEnabled()
        : template.organizationId === user.organizationId);
    if (!visible) throw new NotFoundException('Template not found');
    return template;
  }

  private async loadDefinition(user: User, id: string): Promise<Record<string, unknown>> {
    const template = await this.getVisible(user, id);
    // Same rule as file import: this server cannot read a bundle saved on a newer version
    if (isVersionGreaterThan(template.tooljetVersion, globalThis.TOOLJET_VERSION)) {
      throw new BadRequestException('Template was saved on a newer ToolJet version');
    }
    const row = await dbTransactionWrap((manager: EntityManager) =>
      manager.findOne(CustomTemplateDefinition, { where: { templateId: template.id } })
    );
    if (!row) throw new NotFoundException('Template not found');
    // Stored bundles keep the version they were saved at; the importer upgrades them as it does for built-in templates
    return { ...row.definition, tooljet_version: template.tooljetVersion };
  }

  private isInstanceScopeEnabled(): boolean {
    return getTooljetEdition() !== 'cloud';
  }

  private async getRoles(user: User): Promise<Roles> {
    const permissions = await this.abilityService.resourceActionsPermission(user, {
      organizationId: user.organizationId,
    });
    return { isWorkspaceAdmin: !!permissions?.isAdmin, superAdmin: isSuperAdmin(user) };
  }

  /** Builder: own workspace templates. Workspace admin: any template of the workspace. Super admin: instance templates. */
  private canManage(template: CustomTemplate, user: User, roles: Roles): boolean {
    if (template.visibility === CUSTOM_TEMPLATE_VISIBILITY.INSTANCE) return roles.superAdmin;
    if (template.organizationId !== user.organizationId) return false;
    return roles.isWorkspaceAdmin || roles.superAdmin || (!!template.createdBy && template.createdBy === user.id);
  }

  private async getManageable(user: User, id: string, roles: Roles): Promise<CustomTemplate> {
    const template = await this.getVisible(user, id);
    if (!this.canManage(template, user, roles)) throw new ForbiddenException('You cannot change this template');
    return template;
  }

  private toRow(template: CustomTemplate, user: User, roles: Roles): CustomTemplateRow {
    const creator = (template as CustomTemplate & { creator?: User }).creator;
    return Object.assign(template, {
      createdByName: creator ? [creator.firstName, creator.lastName].filter(Boolean).join(' ') || null : null,
      canManage: this.canManage(template, user, roles),
    });
  }

  private async exportBundle(user: User, roles: Roles, appId: string, versionId: string, includeTjdbSchema: boolean) {
    const sourceApp = await this.assertCanEditApp(user, roles, appId, versionId);

    const tables = includeTjdbSchema ? await this.internalTableRepository.findTables(appId) : [];
    // 'file' also carries a Code-mode app's source, so an app created from the template is not an empty shell
    const result = await this.importExportResourcesService.export(
      user,
      {
        organization_id: user.organizationId,
        app: [{ id: appId, search_params: { version_id: versionId } }],
        tooljet_database: tables,
      },
      user.branchId,
      'file'
    );

    const bundle: CustomTemplateBundle = { ...result, tooljet_version: globalThis.TOOLJET_VERSION };
    // Same rule as file import: a bundle from a newer server cannot be read by this one
    if (isVersionGreaterThan(bundle.tooljet_version, globalThis.TOOLJET_VERSION)) {
      throw new BadRequestException('Template was saved on a newer ToolJet version');
    }
    return {
      bundle,
      tooljetVersion: bundle.tooljet_version as string,
      buildMode: await this.buildModeOf(sourceApp, versionId),
    };
  }

  private async assertCanEditApp(user: User, roles: Roles, appId: string, versionId: string): Promise<App> {
    const sourceApp = await dbTransactionWrap(async (manager: EntityManager) => {
      const app = await manager.findOne(App, { where: { id: appId, organizationId: user.organizationId } });
      const version = app && (await manager.findOne(AppVersion, { where: { id: versionId, appId } }));
      return version ? app : null;
    });
    if (!sourceApp) throw new NotFoundException('App version not found');

    if (roles.isWorkspaceAdmin || roles.superAdmin) return sourceApp;
    const permissions = await this.abilityService.resourceActionsPermission(user, {
      resources: [{ resource: MODULES.APP }],
      organizationId: user.organizationId,
    });
    const appPermissions = permissions?.[MODULES.APP];
    if (!appPermissions?.isAllEditable && !appPermissions?.editableAppsId?.includes(appId)) {
      throw new ForbiddenException('You need edit access to the app to save it as a template');
    }
    return sourceApp;
  }

  private async uniqueHandle(
    manager: EntityManager,
    user: User,
    visibility: CUSTOM_TEMPLATE_VISIBILITY,
    name: string
  ): Promise<string> {
    const base = toHandle(name);
    const scope =
      visibility === CUSTOM_TEMPLATE_VISIBILITY.INSTANCE
        ? { visibility }
        : { visibility, organizationId: user.organizationId };
    const taken = new Set(
      (
        await manager.find(CustomTemplate, {
          where: { ...scope, handle: In([base, ...Array.from({ length: 50 }, (_, i) => `${base}-${i + 2}`)]) },
          select: ['handle'],
        })
      ).map((row) => row.handle)
    );
    if (!taken.has(base)) return base;
    for (let suffix = 2; suffix <= 51; suffix++) {
      if (!taken.has(`${base}-${suffix}`)) return `${base}-${suffix}`;
    }
    throw new BadRequestException('Too many templates share this name; pick a different name');
  }
}
