import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { User } from '@entities/user.entity';
import { App } from '@entities/app.entity';
import { AppVersion } from '@entities/app_version.entity';
import { CustomTemplate, CUSTOM_TEMPLATE_VISIBILITY } from '@entities/custom_template.entity';
import { CustomTemplateDefinition } from '@entities/custom_template_definition.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import { getTooljetEdition, isSuperAdmin, isVersionGreaterThan } from '@helpers/utils.helper';
import { MODULES } from '@modules/app/constants/modules';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { ImportExportResourcesService } from '@modules/import-export-resources/service';
import { InternalTableRepository } from '@modules/tooljet-db/repository';
import { TemplatesService } from '@modules/templates/service';
import { CreateAppFromCustomTemplateDto, CreateCustomTemplateDto, UpdateCustomTemplateDto } from './dto';
import { buildMetadata, CustomTemplateBundle, findSecretWarnings, toHandle } from './template-metadata';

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
    protected readonly templatesService: TemplatesService
  ) {}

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
    return { bundle, tooljetVersion: bundle.tooljet_version as string, buildMode: sourceApp.buildMode ?? 'visual' };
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
