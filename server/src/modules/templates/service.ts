import { BadRequestException, Injectable } from '@nestjs/common';
import { v4 as uuidv4 } from 'uuid';
import { readFileSync } from 'fs';
import { Logger } from 'nestjs-pino';
import { ImportResourcesDto } from '@dto/import-resources.dto';
import { isVersionGreaterThanOrEqual } from 'src/helpers/utils.helper';
import { getMaxCopyNumber } from 'src/helpers/utils.helper';
import * as fs from 'fs';
import * as path from 'path';
import * as zlib from 'zlib';
import { TooljetDbBulkUploadService } from '@modules/tooljet-db/services/tooljet-db-bulk-upload.service';
import { User } from '@entities/user.entity';
import { AppsRepository } from '@modules/apps/repository';
import { AppBase } from '@entities/app_base.entity';
import { EntityManager, Like } from 'typeorm';
import { ImportExportResourcesService } from '@modules/import-export-resources/service';
import { PluginsService } from '@modules/plugins/service';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import {
  assertGitSyncCreateAllowedForOrg,
  assertGitSyncEditAllowedForOrg,
} from '@modules/git-sync-configs/guards/git-sync-edit-guard';
import { defaultThemeName, TJDefaultTheme } from '@modules/organization-themes/constants';
import { TemplateAppManifests } from 'src/../templates';
import { AppVersion } from '@entities/app_version.entity';
import { App } from '@entities/app.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { APP_TYPES } from '@modules/apps/constants';
import { TemplateManifest } from './template-assets';
import { escapeLike, nextTemplateAppName } from './default-app-name';

type TemplateDefinitionWithTables = { tooljet_database?: Array<{ id?: string }> };

@Injectable()
export class TemplatesService {
  constructor(
    protected importExportResourcesService: ImportExportResourcesService,
    protected appsRepository: AppsRepository,
    protected tooljetDbBulkUploadService: TooljetDbBulkUploadService,
    protected pluginsService: PluginsService,
    protected logger: Logger,
    protected licenseTermsService: LicenseTermsService,
    protected gitSyncConfigsUtilService: GitSyncConfigsUtilService
  ) {}

  /** Throws when the workspace is plan-locked, or git sync makes this version read-only. */
  async assertGitSyncAllowsEdit(
    organizationId: string,
    version: Pick<AppVersion, 'branchId' | 'isSynced' | 'status'>
  ): Promise<void> {
    await assertGitSyncEditAllowedForOrg(
      this.gitSyncConfigsUtilService,
      organizationId,
      { branchId: version.branchId, isSynced: version.isSynced, status: version.status },
      'version'
    );
  }

  async isGitSyncEnabled(organizationId: string): Promise<boolean> {
    return (await this.gitSyncConfigsUtilService.getDetails(organizationId)).isEnabled;
  }

  async perform(
    currentUser: User,
    identifier: string,
    appName: string,
    dependentPlugins: Array<string>,
    shouldAutoImportPlugin: boolean
  ) {
    return this.performFromDefinition(
      currentUser,
      this.findTemplateDefinition(identifier),
      appName,
      dependentPlugins,
      shouldAutoImportPlugin,
      identifier
    );
  }

  /**
   * Creates an app from an already-loaded definition. Built-in templates load it from disk and pass their `identifier`
   * (needed to seed sample rows); custom templates load it from the database and pass none.
   */
  async performFromDefinition(
    currentUser: User,
    definition: any,
    appName: string,
    dependentPlugins: Array<string>,
    shouldAutoImportPlugin: boolean,
    identifier?: string,
    existingAppId?: string,
    manager?: EntityManager
  ) {
    // Adding a version to an app that exists is not creating an app, so the create guard does not apply to it
    if (!existingAppId) {
      await assertGitSyncCreateAllowedForOrg(
        this.gitSyncConfigsUtilService,
        currentUser.organizationId,
        currentUser.branchId,
        'template app'
      );
    }
    // user.branchId is resolved server-side (explicit branch_id param, else the default branch) and checked against
    // the workspace, so a request that arrives before the client knows its branch still lands on the default branch
    // and is rejected here rather than creating an app on it.
    let templateDefinition = definition;
    if (!(await this.licenseTermsService.getLicenseTerms(LICENSE_FIELD.CUSTOM_THEMES, currentUser.organizationId)))
      templateDefinition = this.withThemeColours(templateDefinition);
    if (dependentPlugins?.length)
      await this.pluginsService.autoInstallPluginsForTemplates(dependentPlugins, shouldAutoImportPlugin);
    // The extra arguments only exist when adding a version to an app that exists
    const target: [string?, EntityManager?] = existingAppId ? [existingAppId, manager] : [];
    return this.importTemplate(currentUser, templateDefinition, appName, identifier, currentUser.branchId, ...target);
  }

  // Free plans ignore app themes: write in their light colours (icons use placeholder text), keep the default theme
  protected withThemeColours(templateDefinition: any) {
    const colours = templateDefinition.app?.[0]?.definition?.appV2?.appVersions?.[0]?.globalSettings?.theme?.definition;
    if (!colours) return templateDefinition;

    const app = JSON.parse(
      JSON.stringify(templateDefinition.app)
        .replace(/"appMode":"auto"/g, '"appMode":"light"')
        .replace(/var\(--cc-default-icon\)/g, 'var(--cc-placeholder-text)')
        .replace(/var\(--cc-(\w+)-(\w+)\)/g, (token, type, group) => colours[group]?.colors?.[type]?.light ?? token)
    );
    const theme = { name: defaultThemeName, definition: TJDefaultTheme };
    app[0].definition.appV2.appVersions.forEach((version) => Object.assign(version.globalSettings ?? {}, { theme }));
    return { ...templateDefinition, app };
  }

  // Template table ids are fixed in definition.json, and import keeps each one as the table's co_relation_id. Reusing
  // them would make a second app from the same template attach to the first app's tables (and fail to seed them again),
  // so every import gets new ids, replaced everywhere they appear: tables, query table_ids and foreign keys.
  protected withFreshTableIds<T extends TemplateDefinitionWithTables>(templateDefinition: T): T {
    const tables = templateDefinition?.tooljet_database ?? [];
    if (!tables.length) return templateDefinition;

    let serialised = JSON.stringify(templateDefinition);
    for (const { id } of tables) if (id) serialised = serialised.split(id).join(uuidv4());
    return JSON.parse(serialised) as T;
  }

  async createSampleApp(currentUser: User) {
    const name = 'Sample app ';
    const allSampleApps = await this.appsRepository.manager.find(AppBase, {
      where: {
        organizationId: currentUser.organizationId,
        name: Like(`${name}%`),
      },
    });
    const existNameList = allSampleApps.map((app) => app.name);
    const maxNumber = getMaxCopyNumber(existNameList, ' ');
    const nameWithCount = `${name} ${maxNumber}`;
    const sampleAppDef = this.readTemplateJson('templates/sample_app_def.json');
    if (sampleAppDef?.app?.[0]?.definition?.appV2) {
      delete sampleAppDef.app[0].definition.appV2.slug;
    }
    return this.importTemplate(currentUser, sampleAppDef, nameWithCount);
  }

  async createSampleOnboardApp(currentUser: User) {
    const name = 'Product inventory';
    const sampleAppDef = this.readTemplateJson('templates/onboard_sample_app.json');
    // Give each instance a fresh co_relation_id so the onboarding app is not
    // treated as the same git entity across workspaces (the template JSON has a
    // hardcoded appV2.id that createImportedAppForUser would otherwise copy verbatim).
    // Also drop the hardcoded slug for the same reason — see createSampleApp above.
    if (sampleAppDef?.app?.[0]?.definition?.appV2) {
      sampleAppDef.app[0].definition.appV2.id = uuidv4();
      delete sampleAppDef.app[0].definition.appV2.slug;
    }
    return this.importTemplate(currentUser, sampleAppDef, name);
  }

  async importTemplate(
    currentUser: User,
    templateDefinition: any,
    appName: string,
    identifier?: string,
    branchId?: string,
    existingAppId?: string,
    manager?: EntityManager
  ) {
    templateDefinition = this.withFreshTableIds(templateDefinition);
    const importDto = new ImportResourcesDto();
    importDto.organization_id = currentUser.organizationId;
    importDto.app = templateDefinition.app || templateDefinition.appV2;
    importDto.tooljet_database = templateDefinition.tooljet_database;
    importDto.tooljet_version = templateDefinition.tooljet_version;
    if (branchId) importDto.branchId = branchId;

    if (isVersionGreaterThanOrEqual(templateDefinition.tooljet_version, '2.16.0')) {
      importDto.app[0].appName = appName;
      const importedResources = await this.importExportResourcesService.import(
        currentUser,
        importDto,
        false,
        false,
        true,
        manager,
        existingAppId
      );

      const tableNameMapping: {
        [key: string]: { id: string; table_name: string };
      } = importedResources.tableNameMapping;
      const entries = Object.entries(tableNameMapping);

      for (let i = 0; i < entries.length; i++) {
        const [key, { id: tableId }] = entries[i];
        const tableIdFromDefinition = key;
        const newTableid = tableId;

        const tableDetails = templateDefinition.tooljet_database.find(
          (table: Record<string, any>) => table.id === tableIdFromDefinition
        );

        // Only built-in templates ship sample rows; custom templates carry table structure only
        if (tableDetails && identifier) {
          const tableNameAsPerDefinition = tableDetails.table_name;
          // Seed one table at a time, in definition order: foreign keys already exist at this point,
          // so a referencing table must wait until the table it points to has its rows.
          await this.processCsvFile(identifier, tableNameAsPerDefinition, newTableid, currentUser.organizationId);
        }
      }

      return importedResources;
    } else {
      const importedApp = await this.importExportResourcesService.legacyImport(
        currentUser,
        templateDefinition,
        appName
      );

      return {
        app: [importedApp],
        tooljet_database: [],
      };
    }
  }

  // Only known template ids reach the file system: the id becomes part of a file path
  findManifest(identifier: string): TemplateManifest {
    const manifest = (TemplateAppManifests as TemplateManifest[]).find((m) => m.id === identifier);
    if (!manifest) throw new BadRequestException('App definition not found');
    return manifest;
  }

  findTemplateDefinition(identifier: string) {
    this.findManifest(identifier);
    try {
      return this.readTemplateJson(`templates/${identifier}/definition.json`);
    } catch (err) {
      this.logger.error(err);
      throw new BadRequestException('App definition not found');
    }
  }

  // Names are unique per (branch, app type), so look on the branch the app will be created on. The workspace filter
  // also keeps a branchId from another workspace from revealing that workspace's app names.
  async getDefaultAppName(user: User, identifier: string, branchId?: string): Promise<string> {
    return this.nextFreeAppName(user, this.findManifest(identifier).name, branchId);
  }

  async nextFreeAppName(user: User, name: string, branchId?: string): Promise<string> {
    const manager = this.appsRepository.manager;
    const targetBranchId =
      branchId ??
      (
        await manager.findOne(WorkspaceBranch, {
          where: { organizationId: user.organizationId, isDefault: true },
          select: ['id'],
        })
      )?.id;
    if (!targetBranchId) return name;

    const rows: Array<{ app_name: string }> = await manager
      .createQueryBuilder(AppVersion, 'av')
      .select('DISTINCT av.app_name', 'app_name')
      .innerJoin(App, 'app', 'app.id = av.app_id')
      .where('app.organization_id = :organizationId', { organizationId: user.organizationId })
      .andWhere('app.type = :type', { type: APP_TYPES.FRONT_END })
      .andWhere('av.branch_id = :branchId', { branchId: targetBranchId })
      .andWhere("(av.app_name = :name OR av.app_name LIKE :pattern ESCAPE '\\')", {
        name,
        pattern: `${escapeLike(name)}\\_%`,
      })
      .getRawMany();

    return nextTemplateAppName(
      name,
      rows.map((row) => row.app_name)
    );
  }

  // Templates may be stored Brotli-compressed as `<file>.br`; fall back to the plain JSON file.
  protected readTemplateJson(filePath: string) {
    const compressedPath = `${filePath}.br`;
    const contents = fs.existsSync(compressedPath)
      ? zlib.brotliDecompressSync(readFileSync(compressedPath))
      : readFileSync(filePath);
    return JSON.parse(contents.toString('utf-8'));
  }

  async processCsvFile(identifier: string, tableName: string, tableId: string, organizationId: string) {
    try {
      const csvFilePath = path.join('templates', `${identifier}/data/${tableName}/data.csv`);

      if (fs.existsSync(csvFilePath)) {
        // Read the CSV file and convert it into a buffer
        const fileBuffer = fs.readFileSync(csvFilePath);
        return await this.tooljetDbBulkUploadService.bulkUploadCsv(tableId, fileBuffer, organizationId);
      }
    } catch (error) {
      console.error('Error processing CSV file:', error);
      throw new BadRequestException('Failed to process CSV file');
    }
  }

  async findDepedentPluginsFromTemplateDefinition(identifier: string) {
    return this.findDependentPluginsInDefinition(this.findTemplateDefinition(identifier));
  }

  async findDependentPluginsInDefinition(templateDefinition: any) {
    const importDto = new ImportResourcesDto();
    importDto.app = templateDefinition.app || templateDefinition.appV2;

    const dataSourcesUsedInApps = [];
    importDto.app.forEach((appDefinition) => {
      appDefinition.definition?.appV2.dataSources.forEach((dataSource) => {
        dataSourcesUsedInApps.push(dataSource);
      });
    });
    const { pluginsToBeInstalled, pluginsListIdToDetailsMap } =
      await this.pluginsService.checkIfPluginsToBeInstalled(dataSourcesUsedInApps);
    return { pluginsToBeInstalled, pluginsListIdToDetailsMap };
  }
}
