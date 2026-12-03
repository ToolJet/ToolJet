import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager, FindOptionsOrderValue } from 'typeorm';
import { AppEnvironment } from 'src/entities/app_environments.entity';
import { dbTransactionWrap, getConnectionInstance } from 'src/helpers/database.helper';
import { EffectiveEnvironment, EffectiveEnvironmentSetup, IAppEnvironmentUtilService } from './interfaces/IUtilService';
import { AppVersion, AppVersionType } from '@entities/app_version.entity';
import { App } from '@entities/app.entity';
import { Organization } from '@entities/organization.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { FindOneOptions } from 'typeorm';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import { IAppEnvironmentResponse } from './interfaces/IAppEnvironmentResponse';
import { DataSourceVersion } from '@entities/data_source_version.entity';
import { DataSourceVersionOptions } from '@entities/data_source_version_options.entity';
import { DataSourcesRepository } from '@modules/data-sources/repository';
import { RequestContext } from '@modules/request-context/service';

const ENV_MEMO_KEY = 'tj_appenv_memo';

@Injectable()
export class AppEnvironmentUtilService implements IAppEnvironmentUtilService {
  constructor(protected readonly licenseTermsService: LicenseTermsService) {}
  async updateOptions(options: object, environmentId: string, dataSourceId: string, manager?: EntityManager) {
    await dbTransactionWrap(async (manager: EntityManager) => {
      const defaultDsv = await DataSourcesRepository.findDefaultDsvForDataSource(manager, dataSourceId);
      if (defaultDsv) {
        const dsvo = await manager.findOne(DataSourceVersionOptions, {
          where: { dataSourceVersionId: defaultDsv.id, environmentId },
        });
        if (dsvo) {
          await manager.update(DataSourceVersionOptions, { id: dsvo.id }, { options, updatedAt: new Date() });
        } else {
          await manager.save(
            manager.create(DataSourceVersionOptions, {
              dataSourceVersionId: defaultDsv.id,
              environmentId,
              options,
            })
          );
        }
      }
    }, manager);
  }

  async updateVersionOptions(
    options: object,
    dataSourceVersionId: string,
    environmentId: string,
    manager?: EntityManager
  ) {
    await dbTransactionWrap(async (manager: EntityManager) => {
      await manager.update(
        DataSourceVersionOptions,
        {
          dataSourceVersionId,
          environmentId,
        },
        { options, updatedAt: new Date() }
      );
    }, manager);
  }

  async getByPriority(organizationId: string, ASC = true, manager?: EntityManager): Promise<AppEnvironment> {
    const memoKey = `byPriority:${organizationId}:${ASC ? 'ASC' : 'DESC'}`;
    const cached = this.#getMemo<AppEnvironment>(memoKey);
    if (cached) return cached;

    const m = manager ?? getConnectionInstance().manager;
    const env = await m.findOneOrFail(AppEnvironment, {
      where: { organizationId },
      order: { priority: ASC ? 'ASC' : ('DESC' as FindOptionsOrderValue) },
    });
    this.#setMemo(memoKey, env);
    return env;
  }

  async getEnvironmentByName(name: string, organizationId: string, manager?: EntityManager): Promise<AppEnvironment> {
    const m = manager ?? getConnectionInstance().manager;
    return m.findOne(AppEnvironment, { where: { name, organizationId } });
  }

  async getAllEnvironments(organizationId: string, manager?: EntityManager): Promise<AppEnvironment[]> {
    const m = manager ?? getConnectionInstance().manager;
    return m.find(AppEnvironment, { where: { organizationId } });
  }

  #getMemo<T>(key: string): T | undefined {
    const ctx = RequestContext.currentContext;
    const memo = ctx?.res?.locals?.[ENV_MEMO_KEY] as Record<string, unknown> | undefined;
    return memo?.[key] as T | undefined;
  }

  /** Drops this request's memoised environment reads, so reads after a setup change see the saved setup. */
  clearMemo(): void {
    if (RequestContext.currentContext) RequestContext.setLocals(ENV_MEMO_KEY, {});
  }

  #setMemo<T>(key: string, value: T): void {
    const ctx = RequestContext.currentContext;
    if (!ctx) return;
    const memo = (ctx.res?.locals?.[ENV_MEMO_KEY] as Record<string, unknown>) ?? {};
    memo[key] = value;
    RequestContext.setLocals(ENV_MEMO_KEY, memo);
  }

  async calculateButtonVisibility(
    isMultiEnvironmentEnabled: boolean,
    appVersionEnvironment?: AppEnvironment,
    appId?: string,
    versionId?: string,
    manager?: EntityManager
  ) {
    /* Further conditions can handle from here */
    if (!isMultiEnvironmentEnabled) {
      return {
        shouldRenderPromoteButton: false,
        shouldRenderReleaseButton: true,
      };
    }
    const appDetails = await manager.findOneOrFail(App, {
      select: ['id', 'currentVersionId', 'organizationId'],
      where: { id: appId },
    });
    const isVersionReleased = appDetails.currentVersionId && appDetails.currentVersionId === versionId;
    const isCurrentVersionInProduction = appVersionEnvironment?.isDefault;
    const hasNextEnvironment =
      !!appVersionEnvironment &&
      !!(await this.getNextEnabledEnv(appDetails.organizationId, appVersionEnvironment.id, manager));
    const shouldRenderPromoteButton = !isCurrentVersionInProduction && !isVersionReleased && hasNextEnvironment;
    const shouldRenderReleaseButton =
      (isCurrentVersionInProduction && (await this.canRelease(appDetails.organizationId, manager))) ||
      isVersionReleased;
    return { shouldRenderPromoteButton, shouldRenderReleaseButton };
  }

  /**
   * Client-supplied ids are untrusted. Throws 404 (not 403) when an id belongs to another
   * workspace, so the response does not confirm that it exists.
   */
  async assertOwnedByOrganization(
    organizationId: string,
    { appId, environmentId }: { appId?: string; environmentId?: string },
    manager: EntityManager
  ): Promise<void> {
    if (appId && !(await manager.exists(App, { where: { id: appId, organizationId } }))) {
      throw new NotFoundException();
    }
    if (environmentId && !(await manager.exists(AppEnvironment, { where: { id: environmentId, organizationId } }))) {
      throw new NotFoundException();
    }
  }

  async getSelectedVersion(selectedEnvironmentId: string, appId: string, manager?: EntityManager): Promise<any> {
    const subquery = manager
      .createQueryBuilder(AppEnvironment, 'innerEnv')
      .select('innerEnv.priority')
      .where('innerEnv.id = :selectedEnvironmentId', { selectedEnvironmentId });

    const result = await manager
      .createQueryBuilder(AppVersion, 'appVersion')
      .select([
        'appVersion.name',
        'appVersion.id',
        'appVersion.currentEnvironmentId',
        'appVersion.versionType',
        'appVersion.branchId',
        'appVersion.status',
        'appVersion.isSynced',
      ])
      .addSelect('branch.branch_name', 'branch_name')
      .leftJoin(WorkspaceBranch, 'branch', 'appVersion.branch_id = branch.id')
      .innerJoin(AppEnvironment, 'env', 'appVersion.currentEnvironmentId = env.id')
      .where(`env.priority >= (${subquery.getQuery()})`)
      .setParameters(subquery.getParameters())
      .andWhere('appVersion.appId = :appId', { appId })
      .orderBy('appVersion.updatedAt', 'DESC')
      .limit(1)
      .getRawOne();

    if (!result) {
      return null;
    }

    const versionType = result.appVersion_version_type;
    const branchName = result.branch_name;

    return {
      name: result.appVersion_name,
      id: result.appVersion_id,
      currentEnvironmentId: result.appVersion_current_environment_id,
      current_environment_id: result.appVersion_current_environment_id,
      versionType,
      status: result.appVersion_status,
      isSynced: result.appVersion_is_synced,
      ...(versionType === AppVersionType.BRANCH && branchName ? { displayName: branchName } : {}),
    };
  }

  /**
   * Resolves the environment a request runs against. No environment requested → the editable one
   * (400 when none is; a read or run passes `forRead` and gets the first enabled one). A disabled environment → 403.
   *
   * Deliberately does NOT check that requestedEnvironmentId belongs to organizationId: callers that
   * join on it (TooljetDbRelationResolverService.resolve) rely on a foreign org's id simply matching
   * no rows - fail-closed via absence, not a thrown error. See relation-resolver.service.spec.ts's
   * "foreign workspace's environment id" case for the pinned contract.
   */
  async resolveEnvironmentId(
    organizationId: string,
    requestedEnvironmentId?: string,
    manager?: EntityManager,
    forRead = false
  ): Promise<string> {
    const { envs, editableEnvId, licensed } = await this.getEffectiveSetup(organizationId, manager);

    if (!requestedEnvironmentId) {
      if (editableEnvId) return editableEnvId;
      const firstEnabled = forRead && envs.filter((env) => env.enabled).sort((a, b) => a.priority - b.priority)[0];
      if (!firstEnabled) throw new BadRequestException('No environment is open for editing in this workspace.');
      return firstEnabled.id;
    }

    const requested = envs.find((env) => env.id === requestedEnvironmentId);
    if (requested && !requested.enabled) {
      throw new ForbiddenException(
        licensed
          ? 'This environment is disabled for this workspace.'
          : 'Multi-environment is not enabled for this organization. Please contact the super admin.'
      );
    }

    return requestedEnvironmentId;
  }

  async get(
    organizationId: string,
    id?: string,
    priorityCheck = false,
    manager?: EntityManager
  ): Promise<AppEnvironment> {
    const isMultiEnvironmentEnabled = await this.licenseTermsService.getLicenseTerms(
      LICENSE_FIELD.MULTI_ENVIRONMENT,
      organizationId
    );

    const memoKey = `get:${organizationId}:${id ?? '_'}:${isMultiEnvironmentEnabled ? 'multi' : 'single'}:${priorityCheck ? 'pri' : 'def'}`;
    const cached = this.#getMemo<AppEnvironment>(memoKey);
    if (cached) return cached;

    const m = manager ?? getConnectionInstance().manager;
    let where: FindOneOptions<AppEnvironment>['where'];
    if (id) {
      where = { organizationId, id };
    } else if (priorityCheck || !isMultiEnvironmentEnabled) {
      const { editableEnvId } = await this.getEffectiveSetup(organizationId, m);
      if (!editableEnvId) throw new BadRequestException('No environment is open for editing in this workspace.');
      where = { organizationId, id: editableEnvId };
    } else {
      where = { organizationId, isDefault: true };
    }
    const env = await m.findOneOrFail(AppEnvironment, { where });
    this.#setMemo(memoKey, env);
    return env;
  }

  /**
   * Resolves which environments are usable and which one is editable, independent of the
   * raw stored `enabled` column: unlicensed workspaces always collapse to a single forced
   * environment (see #unlicensedSetup). Licensed workspaces use the stored setup as-is.
   */
  async getEffectiveSetup(organizationId: string, manager?: EntityManager): Promise<EffectiveEnvironmentSetup> {
    const isMultiEnvEnabled = await this.licenseTermsService.getLicenseTerms(
      LICENSE_FIELD.MULTI_ENVIRONMENT,
      organizationId
    );

    const memoKey = `effectiveSetup:${organizationId}:${isMultiEnvEnabled ? 'multi' : 'single'}`;
    const cached = this.#getMemo<EffectiveEnvironmentSetup>(memoKey);
    if (cached) return cached;

    const m = manager ?? getConnectionInstance().manager;

    if (!isMultiEnvEnabled) {
      const setup = await this.#unlicensedSetup(organizationId, m);
      this.#setMemo(memoKey, setup);
      return setup;
    }

    const rows = await m.find(AppEnvironment, {
      where: { organizationId },
      order: { priority: 'ASC' },
    });
    const envs: EffectiveEnvironment[] = rows.map((env) => ({
      id: env.id,
      name: env.name,
      priority: env.priority,
      isDefault: env.isDefault,
      enabled: env.enabled,
    }));
    const organization = await m.findOne(Organization, {
      where: { id: organizationId },
      select: ['id', 'environmentEditingEnabled'],
    });
    const editingEnabled = organization?.environmentEditingEnabled ?? true;
    const firstEnabled = envs.filter((env) => env.enabled).sort((a, b) => a.priority - b.priority)[0];
    const setup: EffectiveEnvironmentSetup = {
      envs,
      editingEnabled,
      editableEnvId: editingEnabled && firstEnabled ? firstEnabled.id : null,
      licensed: true,
    };

    this.#setMemo(memoKey, setup);
    return setup;
  }

  /** Workspaces without the multi-environment licence run Production only, with editing on. */
  async #unlicensedSetup(organizationId: string, manager: EntityManager): Promise<EffectiveEnvironmentSetup> {
    const rows = await manager.find(AppEnvironment, {
      where: { organizationId },
      order: { priority: 'ASC' },
    });
    const envs: EffectiveEnvironment[] = rows.map((env) => ({
      id: env.id,
      name: env.name,
      priority: env.priority,
      isDefault: env.isDefault,
      enabled: env.isDefault,
    }));
    const forcedEnv = envs.find((env) => env.isDefault);
    return {
      envs,
      editingEnabled: true,
      editableEnvId: forcedEnv?.id ?? null,
      licensed: false,
    };
  }

  async isEnabled(organizationId: string, environmentId: string, manager?: EntityManager): Promise<boolean> {
    const { envs } = await this.getEffectiveSetup(organizationId, manager);
    return envs.some((env) => env.id === environmentId && env.enabled);
  }

  async canEdit(organizationId: string, environmentId: string, manager?: EntityManager): Promise<boolean> {
    const { editableEnvId } = await this.getEffectiveSetup(organizationId, manager);
    return environmentId === editableEnvId;
  }

  async getEditableEnv(organizationId: string, manager?: EntityManager): Promise<AppEnvironment | null> {
    const { editableEnvId } = await this.getEffectiveSetup(organizationId, manager);
    if (!editableEnvId) return null;
    const m = manager ?? getConnectionInstance().manager;
    return m.findOne(AppEnvironment, { where: { id: editableEnvId } });
  }

  async getFirstEnabledEnv(organizationId: string, manager?: EntityManager): Promise<AppEnvironment | null> {
    const { envs } = await this.getEffectiveSetup(organizationId, manager);
    const first = envs.filter((env) => env.enabled).sort((a, b) => a.priority - b.priority)[0];
    if (!first) return null;
    const m = manager ?? getConnectionInstance().manager;
    return m.findOne(AppEnvironment, { where: { id: first.id } });
  }

  async getNextEnabledEnv(
    organizationId: string,
    environmentId: string,
    manager?: EntityManager
  ): Promise<AppEnvironment | null> {
    const { envs } = await this.getEffectiveSetup(organizationId, manager);
    const current = envs.find((env) => env.id === environmentId);
    if (!current) return null;
    const next = envs
      .filter((env) => env.enabled && env.priority > current.priority)
      .sort((a, b) => a.priority - b.priority)[0];
    if (!next) return null;
    const m = manager ?? getConnectionInstance().manager;
    return m.findOne(AppEnvironment, { where: { id: next.id } });
  }

  async canRelease(organizationId: string, manager?: EntityManager): Promise<boolean> {
    const { envs, licensed } = await this.getEffectiveSetup(organizationId, manager);
    if (!licensed) return true;
    return envs.some((env) => env.isDefault && env.enabled);
  }

  async getAll(organizationId: string, appId?: string, manager?: EntityManager): Promise<AppEnvironment[]> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const appEnvironments = await manager.find(AppEnvironment, {
        where: {
          organizationId,
        },
        order: {
          priority: 'ASC',
        },
      });

      if (appId) {
        for (const appEnvironment of appEnvironments) {
          const count = await manager.count(AppVersion, {
            where: {
              ...(appEnvironment.priority !== 1 && {
                currentEnvironmentId: appEnvironment.id,
              }),
              appId,
            },
          });

          appEnvironment.appVersionsCount = count;
        }
      }

      const { envs, editableEnvId } = await this.getEffectiveSetup(organizationId, manager);
      const effectiveById = new Map(envs.map((env) => [env.id, env]));
      for (const appEnvironment of appEnvironments) {
        appEnvironment.enabled = effectiveById.get(appEnvironment.id)?.enabled ?? appEnvironment.enabled;
        appEnvironment.allowEdit = appEnvironment.id === editableEnvId;
      }

      return appEnvironments;
    }, manager);
  }

  async getOptions(
    dataSourceId: string,
    organizationId: string,
    environmentId?: string,
    branchId?: string
  ): Promise<DataSourceVersionOptions> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      let envId: string = environmentId;
      let envName: string;

      if (!environmentId) {
        const environment = await this.get(organizationId, null, false, manager);
        envId = environment.id;
        envName = environment.name;
      } else {
        // Fetch environment name for the given environment ID
        const environment = await manager.findOne(AppEnvironment, {
          where: { id: envId, organizationId },
          select: ['name'],
        });
        envName = environment?.name || 'unknown';
      }

      // Branch-aware path: read from data_source_version_options for a specific branch
      if (branchId) {
        const dsv = await manager.findOne(DataSourceVersion, {
          where: { dataSourceId, branchId, isActive: true },
        });
        if (dsv) {
          const dsvo = await manager.findOne(DataSourceVersionOptions, {
            where: { dataSourceVersionId: dsv.id, environmentId: envId },
          });
          if (dsvo) {
            const result = {
              id: dsvo.id,
              options: dsvo.options,
              environmentId: envId,
              dataSourceId,
              createdAt: dsvo.createdAt,
              updatedAt: dsvo.updatedAt,
              environmentName: envName,
            } as any;
            return result;
          }
        }
      }

      // Removed: appVersionId-specific DSV lookup (app_version_id dropped from data_source_versions).
      // Released versions now fall through to the default DSV path below.
      // if (appVersionId) { ... where: { dataSourceId, appVersionId, isActive: true } ... }

      // Default version path: read from data_source_version_options via the default-branch DSV
      const defaultDsv = await DataSourcesRepository.findDefaultDsvForDataSource(manager, dataSourceId);
      if (defaultDsv) {
        const dsvo = await manager.findOne(DataSourceVersionOptions, {
          where: { dataSourceVersionId: defaultDsv.id, environmentId: envId },
        });
        if (dsvo) {
          const result = {
            id: dsvo.id,
            options: dsvo.options,
            environmentId: envId,
            dataSourceId,
            createdAt: dsvo.createdAt,
            updatedAt: dsvo.updatedAt,
            environmentName: envName,
          } as any;
          return result;
        }
      }

      throw new ForbiddenException(
        `No data source version options found for dataSourceId=${dataSourceId}, environmentId=${envId}`
      );
    });
  }

  async init(
    editorVersion: Partial<AppVersion>,
    organizationId: string,
    isMultiEnvironmentEnabled = false,
    manager?: EntityManager
  ): Promise<IAppEnvironmentResponse> {
    const environments: AppEnvironment[] = await this.getAll(organizationId, editorVersion.appId, manager);
    let editorEnvironment: AppEnvironment;
    if (!isMultiEnvironmentEnabled) {
      editorEnvironment = environments.find((env) => env.allowEdit);
    } else {
      const ownEnvironment = environments.find((env) => env.id === editorVersion.currentEnvironmentId);
      // A disabled environment is hidden: show the version in the highest enabled one it was promoted through.
      editorEnvironment = ownEnvironment?.enabled
        ? ownEnvironment
        : (environments
            .filter((env) => env.enabled && env.priority < ownEnvironment?.priority)
            .sort((a, b) => b.priority - a.priority)[0] ?? ownEnvironment);
    }
    const { shouldRenderPromoteButton, shouldRenderReleaseButton } = await this.calculateButtonVisibility(
      isMultiEnvironmentEnabled,
      editorEnvironment,
      editorVersion.appId,
      editorVersion.id,
      manager
    );
    const response: IAppEnvironmentResponse = {
      editorVersion,
      editorEnvironment,
      appVersionEnvironment: editorEnvironment,
      shouldRenderPromoteButton,
      shouldRenderReleaseButton,
      environments,
    };
    return response;
  }
}
