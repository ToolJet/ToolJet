import { DataSource } from '@entities/data_source.entity';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotAcceptableException,
  NotFoundException,
  NotImplementedException,
  Optional,
} from '@nestjs/common';
import * as protobuf from 'protobufjs';
import got from 'got';
import Ajv2020 from 'ajv/dist/2020';
import { CreateArgumentsDto, GetDataSourceOauthUrlDto, TestDataSourceDto } from './dto';
import { dbTransactionWrap } from '@helpers/database.helper';
import { EntityManager, EntityNotFoundError } from 'typeorm';
import { User } from '@entities/user.entity';
import { DataSourceScopes, DataSourceTypes } from './constants';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { CredentialsService } from '@modules/encryption/services/credentials.service';
import { DataSourcesRepository } from './repository';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import { cleanObject, resolveOptionsArrayForOAuth, resolveSourceOptionsForOAuth } from '@helpers/utils.helper';
import {
  validateUrlForSSRF,
  validateHostForSSRF,
  createSSRFSafeLookup,
  SSRF_RUNTIME_CONFIG_KEY,
} from '@helpers/ssrf-protection.helper';
import { decode } from 'js-base64';
import { EncryptionService } from '@modules/encryption/service';
import { OrganizationConstantType } from '@modules/organization-constants/constants';
import { PluginsServiceSelector } from './services/plugin-selector.service';
import { OrganizationConstantsUtilService } from '@modules/organization-constants/util.service';
import { IDataSourcesUtilService } from './interfaces/IUtilService';
import { InMemoryCacheService } from '@modules/inMemoryCache/in-memory-cache.service';
import { DataSourceVersion } from '@entities/data_source_version.entity';
import { DataSourceVersionOptions } from '@entities/data_source_version_options.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { DatasourceUserTokenData } from '@entities/data_source_user_token.entity';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { CustomDomainCacheService } from '@modules/custom-domains/cache.service';
import { onBranch } from '@helpers/branch_scope.helper';
import { Plugin } from '@entities/plugin.entity';

type ManifestOptions = Record<string, { encrypted?: boolean } | undefined>;
type PluginManifest = {
  'tj:encrypted'?: string[];
  options?: ManifestOptions;
  source?: { options?: ManifestOptions };
  properties?: unknown;
};
type StoredOptions = Record<string, { encrypted?: boolean } | undefined>;

// Manifests are stored base64-encoded; fall back to raw JSON.
function parsePluginManifest(data: Uint8Array | Buffer | string): PluginManifest | null {
  const text = typeof data === 'string' ? data : Buffer.from(data).toString('utf8');
  for (const candidate of [() => decode(text), () => text]) {
    try {
      return JSON.parse(candidate());
    } catch {
      continue;
    }
  }
  return null;
}

// Form fields can be nested, e.g. under a dropdown. `key` is the option key; the property name is the fallback.
function passwordFieldKeys(node: unknown, name?: string): string[] {
  if (!node || typeof node !== 'object') return [];
  const { type, key } = node as { type?: unknown; key?: unknown };
  const own = type === 'password' ? (typeof key === 'string' ? key : name) : undefined;
  const nested = Object.entries(node).flatMap(([childName, child]) => passwordFieldKeys(child, childName));
  return own ? [own, ...nested] : nested;
}

export async function pluginEncryptedKeys(
  pluginId: string | null | undefined,
  manager: EntityManager
): Promise<ReadonlySet<string>> {
  if (!pluginId) return new Set();
  const plugin = await manager.findOne(Plugin, { where: { id: pluginId }, relations: ['manifestFile'] });
  const data = plugin?.manifestFile?.data;
  const manifest = data ? parsePluginManifest(data) : null;
  const keys = new Set([
    ...(Array.isArray(manifest?.['tj:encrypted']) ? manifest?.['tj:encrypted'] : []),
    ...passwordFieldKeys(manifest?.properties),
  ]);
  for (const options of [manifest?.options, manifest?.source?.options]) {
    for (const [key, meta] of Object.entries(options ?? {})) {
      if (meta?.encrypted) keys.add(key);
    }
  }
  return keys;
}

export const isConstantReference = (value: unknown): value is string =>
  typeof value === 'string' && (value.includes('{{constants') || value.includes('{{secrets'));

// Encrypted flag = request flag OR plugin manifest OR stored option's flag.
// Credentials hold strings, so other values are stored as JSON.
export function withEncryptedFlags(
  options: Array<object>,
  manifestKeys: ReadonlySet<string>,
  storedOptions?: StoredOptions
): Array<object> {
  return options.map((option) => {
    const key = option['key'];
    const flaggedByRequest = !!option['encrypted'];
    if (!flaggedByRequest && !manifestKeys.has(key) && !storedOptions?.[key]?.encrypted) return option;
    const raw = option['value'];
    const value = raw == null || typeof raw === 'string' ? raw : JSON.stringify(raw);
    if (flaggedByRequest) return { ...option, value };
    return { ...option, encrypted: true, value, ...(isConstantReference(value) && { workspace_constant: value }) };
  });
}

@Injectable()
export class DataSourcesUtilService implements IDataSourcesUtilService {
  constructor(
    protected readonly appEnvironmentUtilService: AppEnvironmentUtilService,
    protected readonly credentialService: CredentialsService,
    protected readonly dataSourceRepository: DataSourcesRepository,
    protected readonly licenseTermsService: LicenseTermsService,
    protected readonly encryptionService: EncryptionService,
    protected readonly pluginsServiceSelector: PluginsServiceSelector,
    protected readonly organizationConstantsUtilService: OrganizationConstantsUtilService,
    protected readonly inMemoryCacheService: InMemoryCacheService,
    protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService,
    @Optional() protected readonly customDomainCacheService?: CustomDomainCacheService
  ) {}

  /**
   * Resolves the host to use as the OAuth2 redirect_uri for datasource authorization
   * flows (e.g. SharePoint). Datasources of this kind use a customer-owned OAuth app
   * (their own Azure AD app registration), whose allowed redirect URI must match the
   * one shown in the UI - which is the organization's active custom domain when one is
   * configured. Falls back to TOOLJET_HOST when no active custom domain exists.
   */
  async resolveOAuthRedirectHost(organizationId?: string): Promise<string> {
    if (organizationId && this.customDomainCacheService) {
      try {
        const activeDomain = await this.customDomainCacheService.getActiveDomainForOrg(organizationId);
        if (activeDomain) return `https://${activeDomain}`;
      } catch {
        // Fall back to TOOLJET_HOST below
      }
    }
    return process.env.TOOLJET_HOST as string;
  }

  /**
   * Rewrites the host of the `redirect_uri` query param on an OAuth2 authorization URL
   * a plugin's authUrl() returned (built with TOOLJET_HOST), to the given redirect host.
   * Centralizing this here means individual plugins never need to know about custom
   * domains - only the path/query the plugin chose for redirect_uri is preserved.
   */
  private overrideRedirectUriHost(authUrl: string, redirectHost: string): string {
    try {
      const url = new URL(authUrl);
      const currentRedirectUri = url.searchParams.get('redirect_uri');
      if (!currentRedirectUri) return authUrl;
      const currentRedirectUrl = new URL(currentRedirectUri);
      url.searchParams.set('redirect_uri', `${redirectHost}${currentRedirectUrl.pathname}${currentRedirectUrl.search}`);
      return url.toString();
    } catch {
      return authUrl;
    }
  }

  /** Reads `sourceOptions[key]`, unwrapping the `{ value, encrypted }` shape when present. */
  private getOptionValue(sourceOptions: any, key: string): any {
    const raw = sourceOptions?.[key];
    if (raw && typeof raw === 'object' && 'value' in raw) return raw.value;
    return raw;
  }

  /**
   * Validates that workspace constants are not being added directly on the default (master) branch.
   * PRD requires that workspace constants in encrypted fields must go through a PR workflow.
   */
  private async validateNoConstantsOnDefaultBranch(branchId: string, options: Array<object>): Promise<void> {
    const hasConstantReference = options.some((opt) => {
      if (opt['workspace_constant']) return true;
      return !!opt['encrypted'] && isConstantReference(opt['value']);
    });

    if (!hasConstantReference) return;

    const branch = await dbTransactionWrap(async (manager: EntityManager) => {
      return manager.findOne(WorkspaceBranch, { where: { id: branchId } });
    });

    if (!branch?.isDefault) return;

    // Git sync on but branching not enabled (single-branch mode): there's no other branch to
    // raise a PR from, so the PR-approval requirement doesn't apply — allow constants directly.
    const { isMultiBranchingEnabled } = await this.gitSyncConfigsUtilService.getDetails(branch.organizationId);
    if (!isMultiBranchingEnabled) return;

    throw new BadRequestException(
      'Constants cannot be added directly on master branch and must go through PR approval flow.'
    );
  }

  async create(createArgumentsDto: CreateArgumentsDto, user: User, branchId?: string): Promise<DataSource> {
    // Validate: workspace constants cannot be added directly on the default (master) branch
    const options = await this.applyPluginEncryptedFlags(createArgumentsDto.options, createArgumentsDto.pluginId);
    if (branchId && options?.length) {
      await this.validateNoConstantsOnDefaultBranch(branchId, options);
    }

    return await dbTransactionWrap(async (manager: EntityManager) => {
      const finalName = await this.generateUniqueName(createArgumentsDto.name, user.organizationId, manager);
      const newDataSource = manager.create(DataSource, {
        name: finalName,
        kind: createArgumentsDto.kind,
        pluginId: createArgumentsDto.pluginId,
        organizationId: user.organizationId,
        scope: DataSourceScopes.GLOBAL,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const dataSource = await manager.save(newDataSource);

      // Set co_relation_id = id so git sync serialization can identify this DS
      if (!dataSource.co_relation_id) {
        dataSource.co_relation_id = dataSource.id;
        await manager.update(DataSource, { id: dataSource.id }, { co_relation_id: dataSource.id });
      }

      const allEnvs = await this.appEnvironmentUtilService.getAll(user.organizationId, null, manager);
      const envToUpdate = await this.appEnvironmentUtilService.get(
        user.organizationId,
        createArgumentsDto.environmentId,
        false,
        manager
      );

      if (branchId) {
        // Branch-aware: create ONLY the branch-specific DSV (no default DSV).
        // The default DSV will be created when this branch is merged to main
        // via git pull/deserialize. This prevents the DS from appearing on main
        // before the branch is merged.
        // Multi-branch: a feature-branch DSV is uncommitted from creation, regardless of isSynced.
        const workspaceBranch = await manager.findOne(WorkspaceBranch, { where: { id: branchId } });
        await this.createDataSourceVersionForBranchWithOptions(
          dataSource,
          branchId,
          envToUpdate,
          allEnvs,
          options,
          manager,
          !!workspaceBranch && !workspaceBranch.isDefault
        );

        // A brand-new data source has never been committed, so it must stay
        // isSynced=false at creation regardless of git being enabled — same as
        // apps/modules — and stays correctly included in the "push unsynced
        // datasources" flow.
      } else {
        // No branch: create the default DSV and write options to it
        await this.createDataSourceInAllEnvironments(user.organizationId, dataSource.id, manager);

        await this.appEnvironmentUtilService.updateOptions(
          await this.parseOptionsForCreate(
            options,
            false,
            manager,
            user.organizationId,
            createArgumentsDto.environmentId
          ),
          envToUpdate.id,
          dataSource.id,
          manager
        );

        if (allEnvs?.length) {
          const envsToUpdate = allEnvs.filter((env) => env.id !== envToUpdate.id);
          await Promise.all(
            envsToUpdate?.map(async (env) => {
              await this.appEnvironmentUtilService.updateOptions(
                await this.parseOptionsForCreate(
                  options,
                  true,
                  manager,
                  user.organizationId,
                  createArgumentsDto.environmentId
                ),
                env.id,
                dataSource.id,
                manager
              );
            })
          );
        }
      }

      return dataSource;
    });
  }

  getServiceAndRpcNames(protoDefinition) {
    const root = protobuf.parse(protoDefinition).root;
    const serviceNamesAndMethods = root.nestedArray
      .filter((item): item is protobuf.Service => item instanceof protobuf.Service)
      .reduce((acc, service) => {
        const rpcMethods = service.methodsArray.map((method) => method.name);
        acc[service.name] = rpcMethods;
        return acc;
      }, {});
    return serviceNamesAndMethods;
  }

  /**
   * IMPORTANT: Do not modify this function - it is used in older data migrations
   * that ran before OAuth tokens moved to datasource_user_token_data.
   *
   * Used in migrations:
   * - 1639734070615-BackfillDataSourcesAndQueriesForAppVersions.ts
   * - 1714626631309-CreateSampleDataSourceToExistingWorkspace.ts
   *
   * This function internally calls:
   * - CredentialsService.create()
   */
  async parseOptionsForCreateLegacy(options: Array<object>, resetSecureData = false, manager?: EntityManager) {
    if (!options) return {};
    return await dbTransactionWrap(async (entityManager: EntityManager) => {
      const optionsWithOauth = await this.parseOptionsForOauthDataSourceLegacy(options, resetSecureData);
      const parsedOptions = {};

      for (const option of optionsWithOauth) {
        if (option['encrypted']) {
          if (option['workspace_constant']) {
            const credential = await this.credentialService.create(option['workspace_constant'], entityManager);

            parsedOptions[option['key']] = {
              credential_id: credential.id,
              workspace_constant: option['workspace_constant'],
              encrypted: option['encrypted'],
            };
          } else {
            const credential = await this.credentialService.create(
              resetSecureData ? '' : option['value'] || '',
              entityManager
            );

            parsedOptions[option['key']] = {
              credential_id: credential.id,
              encrypted: option['encrypted'],
            };
          }
        } else {
          parsedOptions[option['key']] = {
            value: option['value'],
            encrypted: false,
          };
        }
      }

      return parsedOptions;
    }, manager);
  }

  async parseOptionsForCreate(
    options: Array<object>,
    resetSecureData = false,
    manager?: EntityManager,
    organizationId?: string,
    environmentId?: string
  ) {
    if (!options) return {};
    return await dbTransactionWrap(async (entityManager: EntityManager) => {
      const optionsWithOauth = await this.parseOptionsForOauthDataSource(
        options,
        entityManager,
        resetSecureData,
        undefined,
        organizationId,
        environmentId
      );
      const parsedOptions = {};

      for (const option of optionsWithOauth) {
        if (option['encrypted']) {
          if (option['workspace_constant']) {
            const credential = await this.credentialService.create(option['workspace_constant'], entityManager);

            parsedOptions[option['key']] = {
              credential_id: credential.id,
              workspace_constant: option['workspace_constant'],
              encrypted: option['encrypted'],
            };
          } else {
            const credential = await this.credentialService.create(
              resetSecureData ? '' : option['value'] || '',
              entityManager
            );

            parsedOptions[option['key']] = {
              credential_id: credential.id,
              encrypted: option['encrypted'],
            };
          }
        } else {
          parsedOptions[option['key']] = {
            value: option['value'],
            encrypted: false,
          };
        }
      }

      return parsedOptions;
    }, manager);
  }

  async parseOptionsForOauthDataSource(
    options: Array<object>,
    manager: EntityManager,
    resetSecureData = false,
    userId?: string,
    organizationId?: string,
    environmentId?: string,
    dataSourceOptionId?: string,
    dataSourceId?: string
  ) {
    const findOption = (opts: any[], key: string) => opts.find((opt) => opt['key'] === key);

    if (findOption(options, 'oauth2') && findOption(options, 'code')) {
      const provider = findOption(options, 'provider')['value'];
      const authCode = findOption(options, 'code')['value'];
      const pluginIdOption = findOption(options, 'plugin_id');
      const plugin_id = pluginIdOption ? pluginIdOption['value'] : null;
      const queryService = await this.pluginsServiceSelector.getService(plugin_id, provider);

      // const queryService = new allPlugins[provider]();

      // Resolve workspace constants in options before calling accessDetailsFrom
      let resolvedOptions = options;
      if (organizationId && environmentId) {
        resolvedOptions = await resolveOptionsArrayForOAuth(options, (value) =>
          this.resolveConstants(value, organizationId, environmentId)
        );
      }

      let accessDetailsPromise: Promise<any>;

      const cacheKey = `${provider}_${authCode}`;

      if (this.inMemoryCacheService.has(cacheKey)) {
        accessDetailsPromise = this.inMemoryCacheService.get(cacheKey);
      } else {
        accessDetailsPromise = queryService.accessDetailsFrom(authCode, resolvedOptions, resetSecureData);
        this.inMemoryCacheService.set(cacheKey, accessDetailsPromise);
      }
      const accessDetails = await accessDetailsPromise;

      const isMultiAuthEnabled = findOption(options, 'multiple_auth_enabled')?.['value'];

      if (dataSourceOptionId) {
        // New path: save tokens directly to datasource_user_token_data
        let access_token: string | null = null;
        let refresh_token: string | null = null;
        let moreDetails: Record<string, unknown> | null = null;
        // Single-auth rows are always stored under user_id IS NULL (see getUserTokenData) — must
        // stay null here too, or a propagated row lands under a real user_id and the single-auth
        // read path (which queries user_id IS NULL) never finds it on sibling branches.
        const tokenUserId = isMultiAuthEnabled ? userId : null;

        if (isMultiAuthEnabled) {
          const tokenObj: Record<string, any> = { user_id: userId };
          for (const [key, value] of accessDetails) {
            tokenObj[key] = value;
          }
          access_token = tokenObj['access_token'] ?? null;
          refresh_token = tokenObj['refresh_token'] ?? null;
          // Per-user connection details (e.g. salesforce's instance_url) differ between users, so they
          // live on the user's token row rather than in the shared options
          moreDetails = this.extractTokenMoreDetails(tokenObj);
          await this.upsertUserTokenData(
            dataSourceOptionId,
            tokenUserId,
            access_token,
            refresh_token,
            manager,
            moreDetails
          );
        } else {
          // Some plugins (e.g. salesforce) return extra fields alongside access_token/refresh_token
          // (e.g. instance_url) that the plugin's run()/testConnection() also needs. Those aren't
          // tokens, so they don't belong in datasource_user_token_data — push them back into options
          // as regular encrypted fields, same as any other credential, so they keep flowing through
          // the normal parseOptionsForUpdate -> CredentialsService save path.
          for (const [key, value] of accessDetails) {
            if (key === 'access_token') access_token = value;
            else if (key === 'refresh_token') refresh_token = value;
            else options.push({ key, value, encrypted: true });
          }
          await this.upsertUserTokenData(dataSourceOptionId, tokenUserId, access_token, refresh_token, manager);
        }

        // Propagate token to all branches since tokens are branch-invariant. dataSourceId is the
        // data_sources.id (not dataSourceOptionId, which is the DSVO id upsertUserTokenData just
        // wrote directly above) — propagateTokenToAllBranches looks up DataSourceVersion rows by
        // data_source_id, so passing the DSVO id here would silently match zero branches.
        if (dataSourceId) {
          await this.propagateTokenToAllBranches(
            dataSourceId,
            environmentId,
            tokenUserId,
            access_token,
            refresh_token,
            manager,
            moreDetails
          );
        }

        // Strip OAuth flow keys and token keys from options (any extra non-token fields pushed
        // above, e.g. instance_url, are intentionally kept)
        options = options.filter(
          (option) =>
            !['provider', 'code', 'oauth2', 'tokenData', 'access_token', 'refresh_token'].includes(option['key'])
        );
        return options;
      }
      options = options.filter((option) => !['provider', 'code', 'oauth2'].includes(option['key']));
    }

    return options;
  }

  //DO NOT USE! Used for Older migrations which has oauth data in options
  async parseOptionsForOauthDataSourceLegacy(
    options: Array<object>,
    resetSecureData = false,
    userId?: string,
    organizationId?: string,
    environmentId?: string
  ) {
    const findOption = (opts: any[], key: string) => opts.find((opt) => opt['key'] === key);

    if (findOption(options, 'oauth2') && findOption(options, 'code')) {
      const provider = findOption(options, 'provider')['value'];
      const authCode = findOption(options, 'code')['value'];
      const pluginIdOption = findOption(options, 'plugin_id');
      const plugin_id = pluginIdOption ? pluginIdOption['value'] : null;
      const queryService = await this.pluginsServiceSelector.getService(plugin_id, provider);

      // const queryService = new allPlugins[provider]();

      // Resolve workspace constants in options before calling accessDetailsFrom
      let resolvedOptions = options;
      if (organizationId && environmentId) {
        resolvedOptions = await resolveOptionsArrayForOAuth(options, (value) =>
          this.resolveConstants(value, organizationId, environmentId)
        );
      }

      const redirectHost = await this.resolveOAuthRedirectHost(organizationId);
      const optionsForAccessDetails = [
        ...resolvedOptions,
        { key: 'tj_redirect_host', value: redirectHost, encrypted: false },
      ];

      let accessDetailsPromise: Promise<any>;

      const cacheKey = `${provider}_${authCode}`;

      if (this.inMemoryCacheService.has(cacheKey)) {
        accessDetailsPromise = this.inMemoryCacheService.get(cacheKey);
      } else {
        accessDetailsPromise = queryService.accessDetailsFrom(authCode, optionsForAccessDetails, resetSecureData);
        this.inMemoryCacheService.set(cacheKey, accessDetailsPromise);
      }
      const accessDetails = await accessDetailsPromise;

      const isMultiAuthEnabled = findOption(options, 'multiple_auth_enabled')?.['value'];
      if (isMultiAuthEnabled) {
        const newTokenDataObj = { user_id: userId };
        for (const [key, value] of accessDetails) {
          newTokenDataObj[key] = value;
        }
        const existingTokenArray = findOption(options, 'token_data')?.['value'];

        const updatedTokenData = this.getCurrentTokenLegacy(
          isMultiAuthEnabled,
          existingTokenArray,
          newTokenDataObj,
          userId
        );
        options = options.filter((option) => !['provider', 'code', 'oauth2'].includes(option['key']));

        options.push({
          key: 'tokenData',
          value: updatedTokenData,
          encrypted: false,
        });
        return options;
      } else {
        for (const row of accessDetails) {
          const option = {};
          option['key'] = row[0];
          option['value'] = row[1];
          option['encrypted'] = true;

          options.push(option);
        }
      }

      options = options.filter((option) => !['provider', 'code', 'oauth2'].includes(option['key']));
    }

    return options;
  }

  //DO NOT USE ! Used for Older migrations which has oauth data in options
  protected getCurrentTokenLegacy(isMultiAuthEnabled: boolean, tokenData: any, newToken: any, userId: string) {
    if (isMultiAuthEnabled) {
      let tokensArray = [];
      if (tokenData && Array.isArray(tokenData)) {
        let isExisted = false;
        const newTokenData = tokenData.map((token) => {
          if (token.user_id === userId) {
            isExisted = true;
            return { ...token, ...newToken };
          }
          return token;
        });
        if (isExisted) {
          tokensArray = newTokenData;
        } else {
          tokensArray = [...tokenData, newToken];
        }
      } else {
        tokensArray.push(newToken);
      }
      return tokensArray;
    } else {
      return newToken;
    }
  }

  async update(
    dataSourceId: string,
    organizationId: string,
    userId: string,
    name: string,
    options: Array<object>,
    environmentId?: string,
    branchId?: string
  ): Promise<void> {
    const dataSource = await this.dataSourceRepository.findById(dataSourceId, organizationId);

    if (dataSource.type === DataSourceTypes.SAMPLE) {
      throw new BadRequestException('Cannot update configuration of sample data source');
    }

    // Validate: workspace constants cannot be added directly on the default (master) branch
    if (branchId && options?.length && (await this.isDefaultBranch(branchId))) {
      const environment = await this.appEnvironmentUtilService.get(organizationId, environmentId, false);
      const stored = await this.appEnvironmentUtilService.getOptions(
        dataSourceId,
        organizationId,
        environment.id,
        dataSource.scope === DataSourceScopes.GLOBAL ? branchId : null
      );
      await this.validateNoConstantsOnDefaultBranch(
        branchId,
        await this.applyPluginEncryptedFlags(options, dataSource.pluginId, undefined, stored?.options)
      );
    }

    try {
      await dbTransactionWrap(async (manager: EntityManager) => {
        const isMultiEnvEnabled = await this.licenseTermsService.getLicenseTerms(
          LICENSE_FIELD.MULTI_ENVIRONMENT,
          organizationId
        );
        const envToUpdate = await this.appEnvironmentUtilService.get(organizationId, environmentId, false, manager);

        // Detect auth mode toggle — clear all token data for affected environments
        const incomingMultiAuthOption = options.find((o) => o['key'] === 'multiple_auth_enabled');
        const incomingMultiAuthValue = incomingMultiAuthOption?.['value'];

        // if datasource is restapi/microsoft_graph then clear the token data on save
        const shouldClearTokens = ['restapi', 'microsoft_graph'].includes(dataSource.kind);

        // Determine if we should update the isDefault DSV.
        // isDefault = "snapshot of main" — only update it when:
        //   - No branchId (no git sync / license expired)
        //   - branchId is the default (main) branch
        // Skip for feature branches — their edits shouldn't alter the main fallback.
        let shouldUpdateDefault = true;
        if (branchId) {
          const branch = await manager.findOne(WorkspaceBranch, {
            where: { id: branchId },
            select: ['id', 'isDefault'],
          });
          shouldUpdateDefault = !!branch?.isDefault;
        }

        if (isMultiEnvEnabled) {
          const effectiveBranchId = dataSource.scope === DataSourceScopes.GLOBAL ? branchId || null : null;
          const dso = await this.appEnvironmentUtilService.getOptions(
            dataSourceId,
            organizationId,
            envToUpdate.id,
            effectiveBranchId
          );
          dataSource.options = dso.options;

          const existingMultiAuth = dataSource.options?.['multiple_auth_enabled']?.value;
          const authModeToggled = incomingMultiAuthValue !== undefined && incomingMultiAuthValue !== existingMultiAuth;
          if (shouldClearTokens || authModeToggled) {
            await this.deleteAllUserTokenData(dso.id, manager);
          }

          const newOptions = await this.parseOptionsForUpdate(
            dataSource,
            options,
            manager,
            userId,
            organizationId,
            envToUpdate.id,
            dso.id
          );
          if (shouldUpdateDefault) {
            await this.appEnvironmentUtilService.updateOptions(newOptions, envToUpdate.id, dataSource.id, manager);
          }

          // Branch-aware: also update data_source_version_options
          if (effectiveBranchId) {
            let dsv = await manager.findOne(DataSourceVersion, {
              where: {
                dataSourceId: dataSource.id,
                branchId: effectiveBranchId,
                isActive: true,
              },
            });
            if (!dsv) {
              // Auto-create branch DSV (DS was likely created before git sync was enabled)
              dsv = await manager.save(
                manager.create(DataSourceVersion, {
                  dataSourceId: dataSource.id,
                  branchId: effectiveBranchId,
                  name: name || dataSource.name,
                  isActive: true,
                })
              );
              // Seed DSVOs for all environments from default DSV, cloning credentials
              const allEnvs = await this.appEnvironmentUtilService.getAll(organizationId, null, manager);
              const defaultDsv = await DataSourcesRepository.findDefaultDsvForDataSource(manager, dataSource.id);
              for (const env of allEnvs) {
                let sourceOptions: any = {};
                let defaultDsvo: DataSourceVersionOptions | null = null;
                if (defaultDsv) {
                  defaultDsvo = await manager.findOne(DataSourceVersionOptions, {
                    where: {
                      dataSourceVersionId: defaultDsv.id,
                      environmentId: env.id,
                    },
                  });
                  sourceOptions = defaultDsvo?.options ? JSON.parse(JSON.stringify(defaultDsvo.options)) : {};
                }
                // Clone credential rows so branches don't share credential references
                for (const key of Object.keys(sourceOptions)) {
                  const opt = sourceOptions[key];
                  if (opt?.credential_id && opt?.encrypted) {
                    const originalValue = await this.credentialService.getValue(opt.credential_id);
                    const newCredential = await this.credentialService.create(originalValue || '', manager);
                    sourceOptions[key] = {
                      ...opt,
                      credential_id: newCredential.id,
                    };
                  }
                }
                const newDsvo = await manager.save(
                  manager.create(DataSourceVersionOptions, {
                    dataSourceVersionId: dsv.id,
                    environmentId: env.id,
                    options: sourceOptions,
                  })
                );
                // Clone OAuth token rows too — otherwise a datasource with an active OAuth
                // connection appears disconnected on the newly created branch.
                if (defaultDsvo) {
                  await this.duplicateTokenData(defaultDsvo.id, newDsvo.id, manager);
                }
              }
            }
            await this.appEnvironmentUtilService.updateVersionOptions(newOptions, dsv.id, envToUpdate.id, manager);
            // Also update DSV name if DS name changed
            if (name) {
              await this.ensureUniqueActiveNameForUpdate(
                name,
                dataSource.id,
                organizationId,
                manager,
                effectiveBranchId
              );
              await manager.update(DataSourceVersion, dsv.id, {
                name,
                updatedAt: new Date(),
              });
            }
          }
        } else {
          const allEnvs = await this.appEnvironmentUtilService.getAll(organizationId);
          /* 
            Basic plan customer. lets update all environment options. 
            this will help us to run the queries successfully when the user buys enterprise plan 
            */

          // Get branchId once for all environments
          const nonMultiEnvBranchId = dataSource.scope === DataSourceScopes.GLOBAL ? branchId || null : null;
          let dsv = nonMultiEnvBranchId
            ? await manager.findOne(DataSourceVersion, {
                where: {
                  dataSourceId: dataSource.id,
                  branchId: nonMultiEnvBranchId,
                  isActive: true,
                },
              })
            : null;

          // Auto-create branch DSV if missing (DS created before git sync)
          if (nonMultiEnvBranchId && !dsv) {
            dsv = await manager.save(
              manager.create(DataSourceVersion, {
                dataSourceId: dataSource.id,
                branchId: nonMultiEnvBranchId,
                name: name || dataSource.name,
                isActive: true,
              })
            );
            const defaultDsv = await DataSourcesRepository.findDefaultDsvForDataSource(manager, dataSource.id);
            for (const env of allEnvs) {
              let sourceOptions: any = {};
              let defaultDsvo: DataSourceVersionOptions | null = null;
              if (defaultDsv) {
                defaultDsvo = await manager.findOne(DataSourceVersionOptions, {
                  where: {
                    dataSourceVersionId: defaultDsv.id,
                    environmentId: env.id,
                  },
                });
                sourceOptions = defaultDsvo?.options ? JSON.parse(JSON.stringify(defaultDsvo.options)) : {};
              }
              // Clone credential rows so branches don't share credential references
              for (const key of Object.keys(sourceOptions)) {
                const opt = sourceOptions[key];
                if (opt?.credential_id && opt?.encrypted) {
                  const originalValue = await this.credentialService.getValue(opt.credential_id);
                  const newCredential = await this.credentialService.create(originalValue || '', manager);
                  sourceOptions[key] = {
                    ...opt,
                    credential_id: newCredential.id,
                  };
                }
              }
              const newDsvo = await manager.save(
                manager.create(DataSourceVersionOptions, {
                  dataSourceVersionId: dsv.id,
                  environmentId: env.id,
                  options: sourceOptions,
                })
              );
              // Clone OAuth token rows too — otherwise a datasource with an active OAuth
              // connection appears disconnected on the newly created branch.
              if (defaultDsvo) {
                await this.duplicateTokenData(defaultDsvo.id, newDsvo.id, manager);
              }
            }
          }

          for (const env of allEnvs) {
            const dso = await this.appEnvironmentUtilService.getOptions(
              dataSourceId,
              organizationId,
              env.id,
              nonMultiEnvBranchId
            );
            dataSource.options = dso.options;

            const existingMultiAuth = dataSource.options?.['multiple_auth_enabled']?.value;
            const authModeToggled =
              incomingMultiAuthValue !== undefined && incomingMultiAuthValue !== existingMultiAuth;
            if (shouldClearTokens || authModeToggled) {
              await this.deleteAllUserTokenData(dso.id, manager);
            }

            const newOptions = await this.parseOptionsForUpdate(
              dataSource,
              options,
              manager,
              userId,
              organizationId,
              env.id,
              dso.id
            );
            if (shouldUpdateDefault) {
              await this.appEnvironmentUtilService.updateOptions(newOptions, env.id, dataSource.id, manager);
            }

            // Branch-aware: also update version options
            if (dsv) {
              await this.appEnvironmentUtilService.updateVersionOptions(newOptions, dsv.id, env.id, manager);
            }
          }

          // Update DSV name if needed
          if (dsv && name) {
            await this.ensureUniqueActiveNameForUpdate(
              name,
              dataSource.id,
              organizationId,
              manager,
              nonMultiEnvBranchId
            );
            await manager.update(DataSourceVersion, dsv.id, {
              name,
              updatedAt: new Date(),
            });
          }
        }
        const { isEnabled: isGitEnabled } = await this.gitSyncConfigsUtilService.getDetails(organizationId);

        if (!isGitEnabled && name) {
          await this.ensureUniqueActiveNameForUpdate(name, dataSourceId, organizationId, manager);
        }

        const updatableParams = {
          id: dataSourceId,
          name,
          updatedAt: new Date(),
        };

        // Remove keys with undefined values
        cleanObject(updatableParams);

        await manager.save(DataSource, updatableParams);

        if (shouldUpdateDefault && name) {
          const defaultBranchId = await DataSourcesRepository.resolveDefaultBranchId(manager, organizationId);
          if (defaultBranchId) {
            await manager.update(
              DataSourceVersion,
              { dataSourceId, branchId: defaultBranchId },
              { name, updatedAt: new Date() }
            );
          }
        }
      });
    } finally {
      this.inMemoryCacheService.clear();
    }
  }

  async validateOptions(
    dataSourceId: string,
    organizationId: string,
    environmentId: string,
    options: Record<string, any>,
    schema: Record<string, any>
  ): Promise<{ valid: boolean; errors: any[] }> {
    const dataSource = await this.findOneByEnvironment(dataSourceId, environmentId, organizationId);
    const storedOptions: Record<string, any> = dataSource.options || {};

    // Convert options to plain data, decrypting only credential_ids that
    // belong to this datasource (prevents cross-datasource credential reads).
    const data: Record<string, any> = {};
    for (const [key, value] of Object.entries(options)) {
      if (value?.credential_id) {
        const stored = storedOptions[key];
        if (stored?.credential_id === value.credential_id) {
          const decrypted = await this.credentialService.getValue(value.credential_id);
          if (decrypted !== undefined && decrypted !== null && decrypted !== '') {
            data[key] = decrypted;
          }
        }
      } else if (value?.value !== undefined && value?.value !== null && value?.value !== '') {
        data[key] = value.value;
      }
    }

    const ajv = new Ajv2020({
      strict: false,
      allErrors: true,
      removeAdditional: false,
      validateSchema: false,
      coerceTypes: true,
    });
    const validate = ajv.compile(schema);
    const valid = validate(data);
    return { valid: !!valid, errors: validate.errors || [] };
  }

  private async isDefaultBranch(branchId: string): Promise<boolean> {
    const branch = await dbTransactionWrap((manager: EntityManager) =>
      manager.findOne(WorkspaceBranch, { where: { id: branchId }, select: ['id', 'isDefault'] })
    );
    return !!branch?.isDefault;
  }

  // Call before parseOptionsForCreate.
  async applyPluginEncryptedFlags(
    options: Array<object>,
    pluginId: string | null | undefined,
    manager?: EntityManager,
    storedOptions?: StoredOptions
  ): Promise<Array<object>> {
    if (!options) return options;
    const keys = await dbTransactionWrap(
      (entityManager: EntityManager) => pluginEncryptedKeys(pluginId, entityManager),
      manager
    );
    return withEncryptedFlags(options, keys, storedOptions);
  }

  async parseOptionsForUpdate(
    dataSource: DataSource,
    options: Array<object>,
    manager: EntityManager,
    userId?: string,
    organizationId?: string,
    environmentId?: string,
    dataSourceOptionId?: string
  ) {
    if (!options) return {};

    // Token data keys must not be saved to data_source_options — handled by upsertUserTokenData.
    // Exception: intercom's `access_token` is a manually-typed personal access token, not an
    // OAuth-managed field (intercom has no OAuth flow at all) — it must go through the normal
    // credential-save path below, or a saved value would be silently discarded on every update.
    const TOKEN_KEYS = new Set(
      dataSource?.kind === 'intercom'
        ? ['tokenData', 'token_data']
        : ['access_token', 'refresh_token', 'tokenData', 'token_data']
    );

    const resolvedOptions = [];
    const flaggedOptions = await this.applyPluginEncryptedFlags(
      options,
      dataSource?.pluginId,
      manager,
      dataSource?.options
    );
    for (const option of flaggedOptions) {
      if (TOKEN_KEYS.has(option['key'])) continue; // handled by upsertUserTokenData

      if (option['encrypted'] && !option['value'] && dataSource?.options?.[option['key']]?.credential_id) {
        try {
          const value = await this.credentialService.getValue(dataSource.options[option['key']].credential_id);
          resolvedOptions.push({ ...option, value });
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
        } catch (error) {
          resolvedOptions.push(option);
        }
      } else {
        resolvedOptions.push(option);
      }
    }

    const optionsWithOauth = await this.parseOptionsForOauthDataSource(
      resolvedOptions,
      manager,
      false,
      userId,
      organizationId,
      environmentId,
      dataSourceOptionId,
      dataSource?.id
    );
    const parsedOptions = {};

    if (dataSource?.options) {
      for (const key in dataSource.options) {
        if (dataSource.options[key]?.workspace_constant) {
          parsedOptions[key] = {
            workspace_constant: dataSource.options[key].workspace_constant,
            credential_id: dataSource.options[key].credential_id,
            encrypted: dataSource.options[key].encrypted,
          };
        }
      }
    }

    return await dbTransactionWrap(async (entityManager: EntityManager) => {
      for (const option of optionsWithOauth) {
        const key = option['key'];

        // Token keys are managed in datasource_user_token_data
        if (TOKEN_KEYS.has(key)) continue;

        const credentialValue = option['value'];

        if (option['encrypted']) {
          const existingCredentialId =
            dataSource?.options && dataSource.options[key] && dataSource.options[key]['credential_id'];

          if (credentialValue && (credentialValue.includes('{{constants') || credentialValue.includes('{{secrets'))) {
            if (!parsedOptions[key]) {
              parsedOptions[key] = {};
            }
            parsedOptions[key].workspace_constant = credentialValue;
          } else {
            // The new value is not a constant reference — always clear workspace_constant
            // if it was previously set. The old check compared against the stored credential
            // value, but in multi-environment loops the credential gets updated on the first
            // iteration, making subsequent comparisons see equal values and skip the delete.
            if (parsedOptions[key]?.workspace_constant && credentialValue !== undefined) {
              delete parsedOptions[key].workspace_constant;
            }
          }

          if (existingCredentialId) {
            if (credentialValue !== undefined) {
              await this.credentialService.update(existingCredentialId, credentialValue || '');
            }

            if (!parsedOptions[key]) {
              parsedOptions[key] = {};
            }
            parsedOptions[key].credential_id = existingCredentialId;
            parsedOptions[key].encrypted = option['encrypted'];
          } else {
            const credential = await this.credentialService.create(credentialValue || '', entityManager);

            if (!parsedOptions[key]) {
              parsedOptions[key] = {};
            }
            parsedOptions[key].credential_id = credential.id;
            parsedOptions[key].encrypted = option['encrypted'];
          }
        } else {
          parsedOptions[key] = {
            value: credentialValue,
            encrypted: false,
          };
        }
      }

      return parsedOptions;
    }, manager);
  }

  async findAllByOrganization(organizationId: string): Promise<Pick<DataSource, 'id' | 'name' | 'kind'>[]> {
    return this.dataSourceRepository.find({
      where: { organizationId },
      select: ['id', 'name', 'kind'],
    });
  }

  async findOneWithName(name: string, organizationId: string): Promise<DataSource> {
    return this.dataSourceRepository.findOneOrFail({
      // Exact (case-sensitive) match: names differing only in casing are distinct
      // data sources, so ILike would ambiguously resolve to an arbitrary one.
      where: { name, organizationId },
      relations: [
        'apps',
        'appVersion',
        'appVersion.app',
        'plugin',
        'plugin.iconFile',
        'plugin.manifestFile',
        'plugin.operationsFile',
      ],
    });
  }

  async findOneByEnvironment(
    dataSourceId: string,
    environmentId: string,
    organizationId?: string,
    branchId?: string
  ): Promise<DataSource> {
    let dataSource: DataSource;
    try {
      dataSource = await this.dataSourceRepository.findOneOrFail({
        where: { id: dataSourceId, organizationId },
        relations: [
          'apps',
          'appVersion',
          'appVersion.app',
          'plugin',
          'plugin.iconFile',
          'plugin.manifestFile',
          'plugin.operationsFile',
        ],
      });
    } catch (error) {
      if (error instanceof EntityNotFoundError) {
        throw new NotFoundException('Data source not found');
      }
      throw error;
    }

    if (!environmentId) {
      //fix for env id issue when importing cloud/enterprise apps to CE
      const env = await this.appEnvironmentUtilService.get(organizationId, null);
      environmentId = env?.id;
      if (!environmentId) {
        throw new NotAcceptableException('Environment id should not be empty');
      }
    }

    if (dataSource.pluginId) {
      dataSource.plugin.iconFile.data = dataSource.plugin.iconFile.data.toString('utf8');
      dataSource.plugin.manifestFile.data = JSON.parse(decode(dataSource.plugin.manifestFile.data.toString('utf8')));
      dataSource.plugin.operationsFile.data = JSON.parse(
        decode(dataSource.plugin.operationsFile.data.toString('utf8'))
      );
    }

    // Branch-aware option resolution for global data sources
    const effectiveBranchId = dataSource.scope === DataSourceScopes.GLOBAL ? branchId || null : null;

    dataSource.options = (
      await this.appEnvironmentUtilService.getOptions(dataSourceId, organizationId, environmentId, effectiveBranchId)
    ).options;

    return dataSource;
  }

  // collectedSecretValues, when passed, accumulates resolved SECRET plaintexts so callers can scrub them from metadata.
  async resolveConstants(
    str: string,
    organizationId: string,
    environmentId: string,
    user?: User,
    collectedSecretValues?: string[]
  ): Promise<string> {
    const regex = /\{\{(constants|secrets)\.(.*?)\}\}/g;

    const matches = Array.from(str.matchAll(regex));

    if (matches.length === 0) return str;

    const replacements = await Promise.all(
      matches.map(async ([fullMatch, prefix, key]) => {
        if (prefix !== 'constants' && prefix !== 'secrets') return fullMatch;

        const type = prefix === 'constants' ? OrganizationConstantType.GLOBAL : OrganizationConstantType.SECRET;

        try {
          const constant = await this.organizationConstantsUtilService.getOrgEnvironmentConstant(
            key,
            organizationId,
            environmentId,
            type
          );

          if (!constant) return fullMatch;

          const resolved = await this.encryptionService.decryptColumnValue(
            'org_environment_constant_values',
            organizationId,
            constant.value
          );

          if (type === OrganizationConstantType.SECRET && collectedSecretValues && typeof resolved === 'string') {
            collectedSecretValues.push(resolved);
          }

          return resolved;
        } catch (error) {
          console.error(`Error resolving constant ${key}:`, error);
          return fullMatch;
        }
      })
    );

    let result = str;
    for (let i = 0; i < matches.length; i++) {
      // Replacer function: a plain string would read `$&` and `$'` as patterns.
      result = result.replace(matches[i][0], () => replacements[i]);
    }

    return result;
  }

  async resolveKeyValuePair(arr, organization_id, environment_id) {
    if (!Array.isArray(arr)) {
      return this.resolveValue(arr, organization_id, environment_id);
    }

    return Promise.all(arr.map((item) => this.resolveValue(item, organization_id, environment_id)));
  }

  async resolveValue(value, organization_id, environment_id) {
    const constantMatcher = /{{constants|secrets|globals.server\..+?}}/g;

    if (typeof value === 'string' && constantMatcher.test(value)) {
      return await this.resolveConstants(value, organization_id, environment_id);
    }

    // Return the value as is if no match is found or if it's not a string
    return value;
  }

  async testConnection(
    testDataSourceDto: TestDataSourceDto,
    organization_id: string,
    dataSourceId?: string,
    branchId?: string,
    context?: { dataSource?: DataSource; canEditDataSource?: boolean }
  ): Promise<object> {
    // const { kind, options, plugin_id, environment_id } = testDataSourceDto;
    const { environment_id } = testDataSourceDto;
    let { kind, options, plugin_id } = testDataSourceDto;

    let result = {};

    // A credential_id in the body must belong to the data source being tested (path :id) -
    // otherwise a caller could supply another data source's/tenant's credential_id and have
    // it decrypted and forwarded to a plugin-controlled endpoint. Mirrors the ownership check
    // in validateOptions(). Skipped for callers that don't test against a persisted data
    // source (e.g. testSampleDBConnection, which already loads its own options from the DB).
    if (dataSourceId) {
      const storedOptions =
        (await this.appEnvironmentUtilService.getOptions(dataSourceId, organization_id, environment_id, branchId))
          ?.options || {};

      if (context?.dataSource) {
        kind = context.dataSource.kind;
        plugin_id = context.dataSource.pluginId;
      }

      if (context && context.canEditDataSource === false) {
        options = storedOptions;
      } else {
        for (const key of Object.keys(options || {})) {
          const credentialId = options[key]?.['credential_id'];
          if (credentialId && storedOptions[key]?.['credential_id'] !== credentialId) {
            throw new ForbiddenException('credential_id does not belong to this data source');
          }
        }
      }
    }

    const parsedOptions = JSON.parse(JSON.stringify(options || {}));

    // need to match if currentOption is a contant, {{constants.psql_db}
    const constantMatcher = /{{constants|secrets|globals.server\..+?}}/g;

    for (const key of Object.keys(parsedOptions)) {
      let currentOption = parsedOptions[key]?.['value'];

      if (Array.isArray(currentOption)) {
        // Resolve each element in the array
        currentOption = await Promise.all(
          currentOption.map((element) => this.resolveKeyValuePair(element, organization_id, environment_id))
        );
      } else {
        // Resolve single value
        currentOption = await this.resolveValue(currentOption, organization_id, environment_id);
      }

      // Update the parsedOptions with the resolved value(s)
      parsedOptions[key]['value'] = currentOption;
    }

    try {
      const sourceOptions = {};

      for (const key of Object.keys(parsedOptions)) {
        const credentialId = parsedOptions[key]?.['credential_id'];
        if (credentialId) {
          const encryptedKeyValue = await this.credentialService.getValue(credentialId);
          constantMatcher.lastIndex = 0;

          //check if encrypted key value is a constant
          if (constantMatcher.test(encryptedKeyValue)) {
            const resolved = await this.resolveConstants(encryptedKeyValue, organization_id, environment_id);
            sourceOptions[key] = resolved;
          } else {
            sourceOptions[key] = encryptedKeyValue;
          }
        } else {
          sourceOptions[key] = parsedOptions[key]['value'];
        }
      }

      // SSRF Protection: `kind`, `plugin_id`, and every value in `sourceOptions` above
      // come straight from the request body — not the data source `:id` in the URL,
      // which the guard chain only checks belongs to the caller's org. Individual
      // plugins protect their own run()/testConnection() paths for the fields they
      // know about; this is a blanket check across every plugin kind reachable here,
      // covering the ones that haven't had a plugin-level fix applied yet.
      // GHSA-v64h-hqhj-2h7r.
      await this.validateTestConnectionOptionsForSSRF(kind, plugin_id, sourceOptions);

      const service = await this.pluginsServiceSelector.getService(plugin_id, kind);
      if (!service?.testConnection) {
        throw new NotImplementedException('testConnection method not implemented');
      }
      result = await service.testConnection(sourceOptions);
    } catch (error) {
      result = {
        status: 'failed',
        ...(error instanceof NotImplementedException ? { category: 'unsupported', supported: false } : {}),
        message: `${error.message}${error?.description ? `: ${error.description}` : ''}
        ${error?.data ? ` - ${JSON.stringify(error.data)}` : ''}`,
      };
    }

    return result;
  }

  /* Handle auth flow starting from Querymanager */
  async authorizeOauth2(
    dataSource: DataSource,
    code: string,
    userId: string,
    environmentId?: string,
    organizationId?: string
  ): Promise<void> {
    const sourceOptions = await this.parseSourceOptions(dataSource.options, organizationId, environmentId);
    const isMultiAuthEnabled = dataSource.options['multiple_auth_enabled']?.value;

    let accessToken: string | null = null;
    let refreshToken: string | null = null;
    let moreDetails: Record<string, unknown> | null = null;

    if (
      [
        'googlesheets',
        'slack',
        'zendesk',
        'salesforce',
        'googlecalendar',
        'snowflake',
        'microsoft_graph',
        'hubspot',
        'xero',
        'bigquery',
        'databricks',
        'asana',
        'confluence',
      ].includes(dataSource.kind)
    ) {
      const newTokenData = await this.fetchAPITokenFromPlugins(
        dataSource,
        code,
        sourceOptions,
        isMultiAuthEnabled,
        userId,
        organizationId
      );
      // Extra fields alongside access_token/refresh_token (e.g. salesforce's instance_url) aren't
      // tokens, so they don't belong in datasource_user_token_data — save them as regular encrypted
      // options instead, same as any other credential, so run()/testConnection() can still see them.
      const extraOptions: Array<{
        key: string;
        value: any;
        encrypted: boolean;
      }> = [];

      if (isMultiAuthEnabled) {
        // newTokenData is a plain object with user_id, access_token, refresh_token
        const tokenObj = newTokenData as Record<string, any>;
        accessToken = tokenObj['access_token'] ?? null;
        refreshToken = tokenObj['refresh_token'] ?? null;
        moreDetails = this.extractTokenMoreDetails(tokenObj);
      } else {
        // newTokenData is an array of [{key, value, encrypted}]
        const tokenArr = newTokenData as Array<Record<string, any>>;
        for (const opt of tokenArr) {
          if (opt['key'] === 'access_token') accessToken = opt['value'];
          else if (opt['key'] === 'refresh_token') refreshToken = opt['value'];
          else extraOptions.push(opt as { key: string; value: any; encrypted: boolean });
        }
      }

      if (extraOptions.length) {
        await this.updateOptions(dataSource.id, extraOptions, organizationId, environmentId);
      }
    } else {
      const newToken = await this.fetchOAuthToken(sourceOptions, code, userId, isMultiAuthEnabled, dataSource);
      accessToken = newToken['access_token'] ?? null;
      refreshToken = newToken['refresh_token'] ?? null;
    }

    // Persist tokens to datasource_user_token_data for the specific environment
    await dbTransactionWrap(async (manager: EntityManager) => {
      const tokenUserId = isMultiAuthEnabled ? userId : null;
      const dso = await this.appEnvironmentUtilService.getOptions(dataSource.id, organizationId, environmentId);
      await this.upsertUserTokenData(dso.id, tokenUserId, accessToken, refreshToken, manager, moreDetails);

      // Propagate token to all branches since tokens are branch-invariant
      await this.propagateTokenToAllBranches(
        dataSource.id,
        environmentId,
        tokenUserId,
        accessToken,
        refreshToken,
        manager,
        moreDetails
      );
    });
  }

  protected async updateOptions(
    dataSourceId: string,
    optionsToMerge: any,
    organizationId: string,
    environmentId?: string,
    branchId?: string
  ): Promise<void> {
    await dbTransactionWrap(async (manager: EntityManager) => {
      const dataSource = await this.findOneByEnvironment(dataSourceId, environmentId, organizationId, branchId);
      const parsedOptions = await this.parseOptionsForUpdate(dataSource, optionsToMerge, manager);
      const envToUpdate = await this.appEnvironmentUtilService.get(organizationId, environmentId, false, manager);
      const oldOptions = dataSource.options || {};
      const updatedOptions = { ...oldOptions, ...parsedOptions };
      const isMultiEnvEnabled = await this.licenseTermsService.getLicenseTerms(
        LICENSE_FIELD.MULTI_ENVIRONMENT,
        organizationId
      );

      // Branch-aware: also update version options
      const effectiveUpdateBranchId = dataSource.scope === DataSourceScopes.GLOBAL ? branchId || null : null;
      const dsv = effectiveUpdateBranchId
        ? await manager.findOne(DataSourceVersion, {
            where: {
              dataSourceId,
              branchId: effectiveUpdateBranchId,
              isActive: true,
            },
          })
        : null;

      // Only update isDefault DSV when not on a feature branch
      let shouldUpdateDefault = true;
      if (branchId) {
        const branch = await manager.findOne(WorkspaceBranch, {
          where: { id: branchId },
          select: ['id', 'isDefault'],
        });
        shouldUpdateDefault = !!branch?.isDefault;
      }

      if (isMultiEnvEnabled) {
        if (shouldUpdateDefault) {
          await this.appEnvironmentUtilService.updateOptions(updatedOptions, envToUpdate.id, dataSourceId, manager);
        }
        if (dsv) {
          await this.appEnvironmentUtilService.updateVersionOptions(updatedOptions, dsv.id, envToUpdate.id, manager);
        }
      } else {
        const allEnvs = await this.appEnvironmentUtilService.getAll(organizationId);
        await Promise.all(
          allEnvs.map(async (env) => {
            if (shouldUpdateDefault) {
              await this.appEnvironmentUtilService.updateOptions(updatedOptions, env.id, dataSourceId, manager);
            }
            if (dsv) {
              await this.appEnvironmentUtilService.updateVersionOptions(updatedOptions, dsv.id, env.id, manager);
            }
          })
        );
      }
    });
  }

  protected checkIfContentTypeIsURLenc(headers: [] = []) {
    const objectHeaders = Object.fromEntries(headers);
    const contentType = objectHeaders['content-type'] ?? objectHeaders['Content-Type'];
    return contentType === 'application/x-www-form-urlencoded';
  }

  protected sanitizeCustomParams(customArray: any) {
    const params = Object.fromEntries(customArray ?? []);
    Object.keys(params).forEach((key) => (params[key] === '' ? delete params[key] : {}));
    return params;
  }

  // Field names observed across data-source plugin `sourceOptions` shapes that carry
  // a raw, user-controlled destination — kept as a flat list rather than a per-kind
  // map since testConnection() only has `kind` as a string, no compile-time plugin
  // type to switch on. ponytail: heuristic, not exhaustive — new plugins should also
  // add their own validateUrlForSSRF() call at the point they build a request, same
  // as the plugins fixed alongside this change.
  private static readonly SSRF_SENSITIVE_OPTION_KEYS = [
    'url',
    'base_url',
    'view_url',
    'access_token_url',
    'endpoint',
    'node',
    'workspaceHost',
  ];

  // Built-in database drivers: `host` is a socket hostname, not an HTTP endpoint, so on EE (runtime
  // config present) the host/port/protocol check is skipped for them. CE and Cloud check every kind, as
  // does any request carrying a marketplace `plugin_id` (which picks the plugin whatever `kind` says).
  private static readonly SSRF_UNCHECKED_DATABASE_KINDS = new Set([
    'postgresql',
    'fujitsupostgres',
    'mysql',
    'mariadb',
    'mssql',
    'oracledb',
    'mongodb',
    'ibmdb',
    'redis',
    'saphana',
    'rethinkdb',
  ]);

  private async validateTestConnectionOptionsForSSRF(
    kind: string,
    pluginId: string | null | undefined,
    sourceOptions: Record<string, any>
  ): Promise<void> {
    for (const key of DataSourcesUtilService.SSRF_SENSITIVE_OPTION_KEYS) {
      const value = sourceOptions?.[key];
      if (typeof value === 'string' && value.length > 0) {
        await validateUrlForSSRF(value);
      }
    }

    // host/port/protocol travel as separate fields on most plugins rather than one
    // URL string — validate the same way the fixed connectors do.
    // The database-kind skip is EE-only (runtime config present); CE and Cloud check the host for every kind.
    const isUncheckedDatabaseKind =
      !!(globalThis as Record<string, unknown>)[SSRF_RUNTIME_CONFIG_KEY] &&
      !pluginId &&
      DataSourcesUtilService.SSRF_UNCHECKED_DATABASE_KINDS.has(kind);
    if (!isUncheckedDatabaseKind && typeof sourceOptions?.host === 'string' && sourceOptions.host.length > 0) {
      // `protocol` is only a scheme when it is http/https; other values (e.g. 'hostname') are not.
      const rawProtocol = typeof sourceOptions?.protocol === 'string' ? sourceOptions.protocol.replace(/:$/, '') : '';
      const protocol = rawProtocol === 'http' || rawProtocol === 'https' ? rawProtocol : 'https';
      const port = sourceOptions?.port ? `:${sourceOptions.port}` : '';
      await validateHostForSSRF(`${sourceOptions.host}${port}`, protocol);
    }
  }

  /* This function fetches the access token from the token url set in REST API (oauth) datasource */
  async fetchOAuthToken(
    sourceOptions: any,
    code: string,
    userId: any,
    isMultiAuthEnabled: boolean,
    dataSource: DataSource,
    organizationId?: string
  ): Promise<any> {
    const isTooljetManagedApp = sourceOptions['oauth_type'] === 'tooljet_app';
    const tooljetHost = isTooljetManagedApp
      ? (process.env.TOOLJET_HOST as string)
      : await this.resolveOAuthRedirectHost(organizationId);
    const accessTokenUrl = sourceOptions['access_token_url'];
    if (isTooljetManagedApp) {
      // Managed (tooljet_app / "Use environment variables") OAuth is handled centrally for the
      // registered providers (google*, snowflake, microsoft_graph, hubspot, ...), which exchange their
      // token through fetchAPITokenFromPlugins() against the provider's own fixed token endpoint.
      // fetchOAuthToken() is the generic path and has no trusted endpoint — the only access_token_url
      // it sees is the request-supplied one. Completing a managed exchange here would therefore POST
      // ToolJet's managed client_id/client_secret (read from server env vars) to a URL the creator
      // chooses, exfiltrating them; the earlier process.env[sourceOptions[key]] form additionally let a
      // caller resolve ANY server env var (PG_PASS, SECRET_KEY_BASE, LOCKBOX_MASTER_KEY, ...) by name.
      // No legitimate managed provider reaches this path, so reject tooljet_app outright for every kind.
      throw new BadRequestException('Managed OAuth (tooljet_app) is not supported for this data source');
    }

    if (!accessTokenUrl) {
      throw new BadRequestException('Missing access_token_url');
    }
    if (!sourceOptions['client_id']) {
      throw new BadRequestException('Missing client_id');
    }

    // Block SSRF before client_id/client_secret ever leave the server: without this,
    // a malicious access_token_url both exfiltrates the OAuth credentials in the POST
    // and lets the attacker's response be trusted back as the active access_token.
    // GHSA-gfwc-3frw-hp8v.
    await validateUrlForSSRF(accessTokenUrl);

    const customParams = this.sanitizeCustomParams(sourceOptions['custom_auth_params']);
    const customAccessTokenHeaders = this.sanitizeCustomParams(sourceOptions['access_token_custom_headers']);

    const baseBodyData = {
      code,
      grant_type: sourceOptions['grant_type'],
      redirect_uri: `${tooljetHost}/oauth2/authorize`,
      ...customParams,
    };

    const headers = {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...customAccessTokenHeaders,
    };

    let bodyData;
    if (sourceOptions.client_auth?.toLowerCase() === 'header') {
      const credentials = Buffer.from(`${sourceOptions['client_id']}:${sourceOptions['client_secret']}`).toString(
        'base64'
      );
      headers['Authorization'] = `Basic ${credentials}`;
      bodyData = baseBodyData;
    } else {
      bodyData = {
        ...baseBodyData,
        client_id: sourceOptions['client_id'],
        client_secret: sourceOptions['client_secret'],
      };
    }

    let response: { statusCode: number; body: string };
    try {
      // Token endpoints answer the POST directly (RFC 6749 §3.2): never follow a redirect, which would
      // re-send client_secret to an unchecked host, and re-check the dialled IP at connect time.
      response = await got(accessTokenUrl, {
        method: 'post',
        headers,
        form: bodyData,
        followRedirect: false,
        lookup: createSSRFSafeLookup(),
      });
    } catch (err) {
      if (err?.code === 'SSRF_BLOCKED') throw new BadRequestException(err.message);
      throw new BadRequestException(this.parseErrorResponse(err?.response?.body, err?.response?.statusCode));
    }

    // With followRedirect off, got resolves 3xx instead of throwing.
    if (response.statusCode >= 300 && response.statusCode < 400) {
      throw new BadRequestException(
        `OAuth token endpoint responded with a redirect (${response.statusCode}); redirects are not followed`
      );
    }

    try {
      const result = JSON.parse(response.body);

      return {
        ...(isMultiAuthEnabled ? { user_id: userId } : {}),
        access_token: result['access_token'],
        refresh_token: result['refresh_token'],
      };
    } catch (err) {
      throw new BadRequestException(this.parseErrorResponse(err?.response?.body, err?.response?.statusCode));
    }
  }

  protected parseErrorResponse(error = 'unknown error', statusCode?: number): any {
    let errorObj = {};
    try {
      errorObj = JSON.parse(error);
    } catch (error) {
      errorObj['error_details'] = error;
    }

    errorObj['status_code'] = statusCode;
    return JSON.stringify(errorObj);
  }

  /* This function fetches auth token only for OAuth plugins */
  async fetchAPITokenFromPlugins(
    dataSource: DataSource,
    code: string,
    sourceOptions: any,
    isMultiAuthEnabled: boolean,
    userId: string,
    organizationId?: string
  ) {
    const queryService = await this.pluginsServiceSelector.getService(dataSource.pluginId, dataSource.kind);
    const isTooljetManagedApp = sourceOptions['oauth_type'] === 'tooljet_app';
    const redirectHost = isTooljetManagedApp
      ? (process.env.TOOLJET_HOST as string)
      : await this.resolveOAuthRedirectHost(organizationId);
    const accessDetails = await queryService.accessDetailsFrom(code, {
      ...sourceOptions,
      tj_redirect_host: redirectHost,
    });
    const options = [];

    if (isMultiAuthEnabled) {
      const tokenObject = { user_id: userId };
      for (const [key, value] of accessDetails) {
        tokenObject[key] = value;
      }
      return tokenObject;
    } else {
      for (const row of accessDetails) {
        const option = {};
        option['key'] = row[0];
        option['value'] = row[1];
        option['encrypted'] = true;

        options.push(option);
      }
      return options;
    }
  }

  async parseSourceOptions(
    options: any,
    organizationId: string,
    environmentId: string,
    user?: User,
    dataSourceOptionId?: string,
    collectedSecretValues?: string[]
  ): Promise<object> {
    // For adhoc queries such as REST API queries, source options will be null
    if (!options) return {};
    const constantMatcher = /\{\{(constants|secrets|globals.server)\..*?\}\}/g;

    for (const key of Object.keys(options)) {
      const currentOption = options[key]?.['value'];
      constantMatcher.lastIndex = 0;

      //! request options are nested arrays with constants and variables
      if (Array.isArray(currentOption)) {
        for (let i = 0; i < currentOption.length; i++) {
          const curr = currentOption[i];
          // Handle nested arrays (like [['', '']])
          if (Array.isArray(curr)) {
            for (let j = 0; j < curr.length; j++) {
              const inner = curr[j];
              constantMatcher.lastIndex = 0;

              if (constantMatcher.test(inner)) {
                const resolved = await this.resolveConstants(
                  inner,
                  organizationId,
                  environmentId,
                  user,
                  collectedSecretValues
                );
                curr[j] = resolved;
              }
            }
          } else if (typeof curr === 'object' && curr !== null) {
            // Handle nested objects in arrays (specifically for Openapi)
            for (const objKey of Object.keys(curr)) {
              const objValue = curr[objKey];
              constantMatcher.lastIndex = 0;

              if (constantMatcher.test(objValue)) {
                const resolved = await this.resolveConstants(
                  objValue,
                  organizationId,
                  environmentId,
                  user,
                  collectedSecretValues
                );
                curr[objKey] = resolved;
              }
            }
          }
        }
      }

      if (constantMatcher.test(currentOption)) {
        const resolved = await this.resolveConstants(
          currentOption,
          organizationId,
          environmentId,
          user,
          collectedSecretValues
        );
        options[key]['value'] = resolved;
      }
    }

    const parsedOptions: Record<string, any> = {};

    for (const key of Object.keys(options)) {
      const option = options[key];
      const encrypted = option['encrypted'];
      if (encrypted) {
        const credentialId = option['credential_id'];
        const value = await this.credentialService.getValue(credentialId);

        if (value.includes('{{constants') || value.includes('{{secrets')) {
          const resolved = await this.resolveConstants(
            value,
            organizationId,
            environmentId,
            user,
            collectedSecretValues
          );
          parsedOptions[key] = resolved;
          continue;
        } else {
          parsedOptions[key] = value;
        }
      } else {
        parsedOptions[key] = option['value'];
      }
    }

    // Append OAuth tokens from datasource_user_token_data when dataSourceOptionId is provided.
    // Not gated on guessing an "auth type" from options — plugin-native OAuth sources
    // (googlesheetsv2, slack, salesforce, ...) don't use the auth_type/grant_type keys at all
    // (those are REST-API-specific; plugin-native sources use authentication_type, or nothing
    // for single-auth), so that heuristic silently skipped the lookup for them. A lookup for a
    // non-OAuth datasource just finds no row via the indexed FK — harmless.
    if (dataSourceOptionId) {
      const isMultiAuth = parsedOptions['multiple_auth_enabled'] === true;
      if (isMultiAuth) {
        // Capture the legacy in-options array (set by the generic per-key loop above from
        // options.tokenData.value) before it gets overwritten below — rows the backfill hasn't
        // migrated to datasource_user_token_data yet still carry their tokens here.
        const legacyTokenData = parsedOptions['tokenData'];
        const tokenRow = await this.getUserTokenData(dataSourceOptionId, user?.id ?? null);
        if (tokenRow) {
          const { more_details, ...tokens } = tokenRow;
          parsedOptions['tokenData'] = [{ user_id: user?.id, ...more_details, ...tokens }];
        } else if (Array.isArray(legacyTokenData)) {
          const legacyEntry = legacyTokenData.find((entry) => entry?.user_id === user?.id);
          parsedOptions['tokenData'] = legacyEntry ? [legacyEntry] : [];
        } else {
          parsedOptions['tokenData'] = [];
        }
      } else {
        const tokenRow = await this.getUserTokenData(dataSourceOptionId, null);
        if (tokenRow) {
          parsedOptions['access_token'] = tokenRow.access_token;
          parsedOptions['refresh_token'] = tokenRow.refresh_token;
          // Some plugins (restapi, graphql, openapi, servicenow) don't read access_token/refresh_token
          // directly — they go through the shared OAuth helper (plugins/*/common/lib/oauth.ts ->
          // validateAndMaybeSetOAuthHeaders), which always reads `tokenData` regardless of multi-auth.
          // For single-auth it expects tokenData to just BE the token object (see getCurrentToken in
          // utils.helper.ts, single-auth branch: `return tokenData`). Populate both shapes.
          parsedOptions['tokenData'] = {
            access_token: tokenRow.access_token,
            refresh_token: tokenRow.refresh_token,
          };
        }
      }
    }

    return parsedOptions;
  }

  async updateOAuthAccessToken(
    accessTokenDetails: object,
    dataSourceOptions: object,
    dataSourceId: string,
    userId: string,
    organizationId: string,
    environmentId?: string
  ) {
    if (!dataSourceId) return;

    const isMultiAuthEnabled = dataSourceOptions['multiple_auth_enabled']?.value;
    const tokenUserId = isMultiAuthEnabled ? userId : null;
    const accessToken = accessTokenDetails['access_token'] ?? null;
    const refreshToken = accessTokenDetails['refresh_token'] ?? null;
    const moreDetails = isMultiAuthEnabled ? this.extractTokenMoreDetails(accessTokenDetails) : null;

    await dbTransactionWrap(async (manager: EntityManager) => {
      const dso = await this.appEnvironmentUtilService.getOptions(dataSourceId, organizationId, environmentId);
      await this.upsertUserTokenData(dso.id, tokenUserId, accessToken, refreshToken, manager, moreDetails);

      // Propagate OAuth token to ALL branches (tokens are branch-invariant)
      await this.propagateTokenToAllBranches(
        dataSourceId,
        environmentId,
        tokenUserId,
        accessToken,
        refreshToken,
        manager,
        moreDetails
      );
    });
  }

  /**
   * When an OAuth token refreshes, propagate the token to all branch versions
   * of this data source so tokens stay in sync across branches.
   */
  protected async propagateTokenToAllBranches(
    dataSourceId: string,
    environmentId: string,
    userId: string | null,
    accessToken: string | null,
    refreshToken: string | null,
    manager: EntityManager,
    moreDetails: Record<string, unknown> | null = null
  ): Promise<void> {
    await dbTransactionWrap(async (manager: EntityManager) => {
      // Find all branch versions for this DS
      const allDSVs = await manager.find(DataSourceVersion, {
        where: { dataSourceId, isActive: true },
      });

      for (const dsv of allDSVs) {
        const dsvo = await manager.findOne(DataSourceVersionOptions, {
          where: { dataSourceVersionId: dsv.id, environmentId },
        });
        if (dsvo) {
          await this.upsertUserTokenData(dsvo.id, userId, accessToken, refreshToken, manager, moreDetails);
        }
      }
    }, manager);
  }

  protected extractTokenMoreDetails(tokenDetails: object): Record<string, unknown> | null {
    const moreDetails = Object.fromEntries(
      Object.entries(tokenDetails ?? {}).filter(
        ([key, value]) => !['user_id', 'access_token', 'refresh_token'].includes(key) && value != null && value !== ''
      )
    );
    return Object.keys(moreDetails).length ? moreDetails : null;
  }

  protected async getUserTokenData(
    dataSourceVersionOptionId: string,
    userId: string | null,
    manager?: EntityManager
  ): Promise<{
    access_token: string | null;
    refresh_token: string | null;
    more_details: Record<string, unknown>;
  } | null> {
    return await dbTransactionWrap(async (mgr: EntityManager) => {
      const qb = mgr
        .createQueryBuilder(DatasourceUserTokenData, 'dst')
        .select(['dst.authToken', 'dst.refreshToken', 'dst.moreDetails'])
        .where('dst.data_source_version_option_id = :dataSourceVersionOptionId', { dataSourceVersionOptionId });

      if (userId !== null) {
        qb.andWhere('dst.user_id = :userId', { userId }); //Multi auth
      } else {
        qb.andWhere('dst.user_id IS NULL'); //Single auth
      }

      const row = await qb.getOne();
      if (!row) return null;

      const access_token = row.authToken
        ? await this.encryptionService.decryptColumnValue('credentials', 'value', row.authToken)
        : null;
      const refresh_token = row.refreshToken
        ? await this.encryptionService.decryptColumnValue('credentials', 'value', row.refreshToken)
        : null;

      return { access_token, refresh_token, more_details: row.moreDetails ?? {} };
    }, manager);
  }

  protected async deleteAllUserTokenData(dataSourceOptionId: string, manager: EntityManager): Promise<void> {
    await manager.delete(DatasourceUserTokenData, {
      dataSourceVersionOptionId: dataSourceOptionId,
    });
  }

  async upsertUserTokenData(
    dataSourceVersionOptionId: string,
    userId: string | null,
    accessToken: string | null,
    refreshToken: string | null,
    manager: EntityManager,
    moreDetails: Record<string, unknown> | null = null
  ): Promise<void> {
    const encryptedAccessToken = accessToken
      ? await this.encryptionService.encryptColumnValue('credentials', 'value', accessToken)
      : null;
    const encryptedRefreshToken = refreshToken
      ? await this.encryptionService.encryptColumnValue('credentials', 'value', refreshToken)
      : null;

    // Build the SET clause dynamically, skipping null tokens for refresh-token-only flows
    const setClauses = ['updated_at = now()'];
    if (accessToken !== null) {
      setClauses.push('auth_token = EXCLUDED.auth_token');
    }
    if (refreshToken !== null) {
      setClauses.push('refresh_token = EXCLUDED.refresh_token');
    }
    // Merged, so a refresh that returns only some details doesn't drop the rest
    if (moreDetails) {
      setClauses.push('more_details = datasource_user_token_data.more_details || EXCLUDED.more_details');
    }
    const serializedMoreDetails = JSON.stringify(moreDetails ?? {});
    const setClause = setClauses.join(', ');

    if (userId !== null) {
      // Multi-auth: conflict target is the partial unique index on (option_id, user_id) WHERE user_id IS NOT NULL
      await manager.query(
        `
        INSERT INTO datasource_user_token_data
          (id, user_id, data_source_version_option_id, auth_token, refresh_token, more_details, created_at, updated_at)
        VALUES
          (gen_random_uuid(), $1::uuid, $2::uuid, $3, $4, $5::jsonb, now(), now())
        ON CONFLICT (data_source_version_option_id, user_id) WHERE user_id IS NOT NULL
        DO UPDATE SET
          ${setClause}
        `,
        [userId, dataSourceVersionOptionId, encryptedAccessToken, encryptedRefreshToken, serializedMoreDetails]
      );
    } else {
      // Single-auth: conflict target is the partial unique index on (option_id) WHERE user_id IS NULL
      await manager.query(
        `
        INSERT INTO datasource_user_token_data
          (id, user_id, data_source_version_option_id, auth_token, refresh_token, more_details, created_at, updated_at)
        VALUES
          (gen_random_uuid(), NULL, $1::uuid, $2, $3, $4::jsonb, now(), now())
        ON CONFLICT (data_source_version_option_id) WHERE user_id IS NULL
        DO UPDATE SET
          ${setClause}
        `,
        [dataSourceVersionOptionId, encryptedAccessToken, encryptedRefreshToken, serializedMoreDetails]
      );
    }
  }

  /**
   * Copies all OAuth token rows from one DataSourceVersionOptions to another (decrypt + re-encrypt).
   * Used whenever a new DSVO is cloned from an existing, already-connected one — e.g. auto-creating
   * a git-sync branch DSV for a datasource that already existed — so the OAuth connection isn't
   * silently lost on the new DSVO.
   */
  async duplicateTokenData(sourceDsvoId: string, targetDsvoId: string, manager: EntityManager): Promise<void> {
    const tokenRows = await manager.find(DatasourceUserTokenData, {
      where: { dataSourceVersionOptionId: sourceDsvoId },
    });

    for (const row of tokenRows) {
      const accessToken = row.authToken
        ? await this.encryptionService.decryptColumnValue('credentials', 'value', row.authToken)
        : null;
      const refreshToken = row.refreshToken
        ? await this.encryptionService.decryptColumnValue('credentials', 'value', row.refreshToken)
        : null;

      await this.upsertUserTokenData(
        targetDsvoId,
        row.userId ?? null,
        accessToken,
        refreshToken,
        manager,
        row.moreDetails ?? null
      );
    }
  }

  async getAuthUrl(getDataSourceOauthUrlDto: GetDataSourceOauthUrlDto): Promise<{ url: string }> {
    const {
      provider,
      source_options = {},
      plugin_id = null,
      environment_id,
      organization_id,
    } = getDataSourceOauthUrlDto;
    const service = await this.pluginsServiceSelector.getService(plugin_id || null, provider);

    let resolvedSourceOptions = source_options;
    if (organization_id && environment_id) {
      resolvedSourceOptions = await resolveSourceOptionsForOAuth(source_options, (value) =>
        this.resolveConstants(value, organization_id, environment_id)
      );
    }

    const authUrl = service.authUrl(resolvedSourceOptions);

    // ToolJet-managed OAuth apps (e.g. Google Sheets, Slack) are registered centrally
    // against TOOLJET_HOST and must never be redirected to a custom domain.
    if (this.getOptionValue(resolvedSourceOptions, 'oauth_type') === 'tooljet_app') {
      return { url: authUrl };
    }

    const redirectHost = await this.resolveOAuthRedirectHost(organization_id);
    return { url: this.overrideRedirectUriHost(authUrl, redirectHost) };
  }

  async createDataSourceInAllEnvironments(
    organizationId: string,
    dataSourceId: string,
    manager?: EntityManager
  ): Promise<void> {
    await dbTransactionWrap(async (manager: EntityManager) => {
      const allEnvs = await this.appEnvironmentUtilService.getAllEnvironments(organizationId, manager);

      // Create default DataSourceVersion + DataSourceVersionOptions
      const dataSource = await manager.findOne(DataSource, {
        where: { id: dataSourceId },
        select: ['id', 'name'],
      });
      const defaultBranchId = await DataSourcesRepository.resolveDefaultBranchId(manager, organizationId);
      const dsv = manager.create(DataSourceVersion, {
        dataSourceId,
        name: dataSource?.name || 'v1',
        isActive: true,
        branchId: defaultBranchId,
      });
      const savedDsv = await manager.save(DataSourceVersion, dsv);

      await Promise.all(
        allEnvs.map((env) => {
          const dsvo = manager.create(DataSourceVersionOptions, {
            dataSourceVersionId: savedDsv.id,
            environmentId: env.id,
            options: {},
          });
          return manager.save(DataSourceVersionOptions, dsvo);
        })
      );
    }, manager);
  }

  /**
   * Creates a branch-specific DSV with options written directly (no default DSV needed).
   * Used when creating a DS on a feature branch — the default DSV is not created
   * until the branch is merged to main via git pull.
   */
  protected async createDataSourceVersionForBranchWithOptions(
    dataSource: DataSource,
    branchId: string,
    envToUpdate: any,
    allEnvs: any[],
    rawOptions: any[],
    manager: EntityManager,
    hasUncommittedChanges = false
  ): Promise<DataSourceVersion> {
    const dsv = manager.create(DataSourceVersion, {
      dataSourceId: dataSource.id,
      branchId,
      name: dataSource.name,
      isActive: true,
      hasUncommittedChanges,
    });
    const savedDsv = await manager.save(DataSourceVersion, dsv);

    // Write parsed options directly to the branch DSV for the selected environment
    const parsedOptions = await this.parseOptionsForCreate(rawOptions, false, manager);
    await manager.save(
      manager.create(DataSourceVersionOptions, {
        dataSourceVersionId: savedDsv.id,
        environmentId: envToUpdate.id,
        options: parsedOptions,
      })
    );

    // Write credential-stripped options for remaining environments
    const otherEnvs = allEnvs.filter((env) => env.id !== envToUpdate.id);
    for (const env of otherEnvs) {
      const strippedOptions = await this.parseOptionsForCreate(rawOptions, true, manager);
      await manager.save(
        manager.create(DataSourceVersionOptions, {
          dataSourceVersionId: savedDsv.id,
          environmentId: env.id,
          options: strippedOptions,
        })
      );
    }

    return savedDsv;
  }
  private escapeRegExp(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  async generateUniqueName(baseName: string, organizationId: string, manager: EntityManager): Promise<string> {
    const escapedBase = baseName.replace(/[%_\\]/g, '\\$&');

    // Case-SENSITIVE collision detection: names differing only in casing are distinct
    // data sources (mirrors idx_unique_active_name_branch on (name, branch_id)), so
    // creating "foo" alongside an existing "Foo" must return "foo" unchanged rather
    // than suffixing it. Only an exact-case match triggers the _N suffix.
    const existing = await manager
      .createQueryBuilder(DataSource, 'ds')
      .where('ds.organizationId = :organizationId', { organizationId })
      .andWhere('ds.name LIKE :name', { name: `${escapedBase}%` })
      .getMany();

    if (!existing.length) return baseName;

    const exactMatch = existing.some((ds) => ds.name === baseName);
    if (!exactMatch) return baseName;

    const usedNumbers = new Set(
      existing
        .map((ds) => {
          const match = ds.name.match(new RegExp(`^${this.escapeRegExp(baseName)}_(\\d+)$`));
          return match ? parseInt(match[1], 10) : null;
        })
        .filter((n): n is number => n !== null)
    );

    let counter = 2;
    while (usedNumbers.has(counter)) {
      counter++;
    }

    return `${baseName}_${counter}`;
  }

  private async ensureUniqueActiveNameForUpdate(
    name: string,
    currentDataSourceId: string,
    organizationId: string,
    manager: EntityManager,
    branchId?: string
  ): Promise<void> {
    // Name uniqueness lives entirely on data_source_versions — data_sources.name is no
    // longer authoritative — so this must query DSVs, not data_sources. Querying
    // data_sources would also ignore the soft-delete model: deleting a DS on a branch
    // only flips its DSV to is_active = false (the data_sources row stays), so a stale
    // data_sources match would wrongly block reusing that name.
    //
    // Filter on is_active = true and mirror whichever DB constraint applies to the row
    // being renamed:
    //   - on a branch  → idx_unique_active_name_branch (active, non-default, per branch)
    //   - off a branch → trg_unique_active_default_dsv_name_per_org (active default, per org)
    const query = manager
      .createQueryBuilder(DataSourceVersion, 'dsv')
      .innerJoin(DataSource, 'ds', 'ds.id = dsv.data_source_id')
      // Case-SENSITIVE match, mirroring idx_unique_active_name_branch on (name, branch_id):
      // renaming to a name that differs only in casing from another DS is allowed.
      .where('dsv.name = :name', { name })
      .andWhere('dsv.isActive = true')
      .andWhere('dsv.dataSourceId != :currentDataSourceId', {
        currentDataSourceId,
      })
      .andWhere('ds.organizationId = :organizationId', { organizationId });

    // onBranch: a legacy 3.21.58 NULL-branch row counts as default-branch, else CleanupLegacyBranchModel hits 23505.
    const scopeBranchId = branchId || (await DataSourcesRepository.resolveDefaultBranchId(manager, organizationId));
    query.andWhere(onBranch('dsv.branch_id', 'scopeBranchId'), { scopeBranchId });

    const existing = await query.getOne();

    if (existing) {
      throw new BadRequestException(`A data source with name "${name}" already exists in this workspace`);
    }
  }
}
