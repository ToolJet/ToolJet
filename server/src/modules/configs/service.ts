import { INSTANCE_SYSTEM_SETTINGS, INSTANCE_USER_SETTINGS } from '@modules/instance-settings/constants';
import { InstanceSettingsUtilService } from '@modules/instance-settings/util.service';
import { Injectable } from '@nestjs/common';
import { IConfigService } from './interfaces/IService';
import { getMcpOAuthPublicConfig } from './mcp-oauth-public-config';
import { InMemoryCacheService } from '@modules/inMemoryCache/in-memory-cache.service';
import { resolveCodeModeIsolation } from '@helpers/code-mode-isolation.helper';
import { isServerManagedMigrationMode } from '../../migration-helpers/migration-mode';

// Instance-wide (not per-user/per-org) settings + env vars. Concurrent calls (the bootstrap burst on
// page load) share one lookup, which is dropped as soon as it settles: a setting saved through the API,
// edited in the database or saved on another server shows up on the very next request. The TTL only
// bounds a lookup that never settles.
const PUBLIC_CONFIG_CACHE_TTL_MS = 30_000;
const PUBLIC_CONFIG_CACHE_KEY = 'public_config';

// Deny by shape, not by memory: a secret added to ALLOWED_CLIENT_CONFIG_VARS stays out of the browser
// unless someone deliberately renames it.
const SECRET_CONFIG_VAR_PATTERN = /secret|password|token|private[_-]?key|credential|passphrase/i;

@Injectable()
export class ConfigService implements IConfigService {
  constructor(
    protected instanceSettingsUtilService: InstanceSettingsUtilService,
    protected readonly inMemoryCacheService: InMemoryCacheService
  ) {}
  async public_config() {
    const cached = this.inMemoryCacheService.get(PUBLIC_CONFIG_CACHE_KEY);
    if (cached) return cached;

    const configPromise = this.computePublicConfig();
    this.inMemoryCacheService.set(PUBLIC_CONFIG_CACHE_KEY, configPromise, PUBLIC_CONFIG_CACHE_TTL_MS);
    configPromise.then(
      () => this.inMemoryCacheService.delete(PUBLIC_CONFIG_CACHE_KEY),
      () => this.inMemoryCacheService.delete(PUBLIC_CONFIG_CACHE_KEY)
    );
    return configPromise;
  }

  private async computePublicConfig() {
    const whitelistedConfigVars = process.env.ALLOWED_CLIENT_CONFIG_VARS
      ? this.fetchAllowedConfigFromEnv()
      : this.fetchDefaultConfig();

    const mapEntries = await Promise.all(
      whitelistedConfigVars.map((envVar) => [envVar, process.env[envVar]] as [string, string])
    );

    const instanceConfigs = await this.instanceSettingsUtilService.getSettings(this.fetchDefaultInstanceConfig());
    const publicConfigVars = {
      ...instanceConfigs,
      ...Object.fromEntries(mapEntries),
    };

    if (publicConfigVars?.ENABLE_WORKFLOWS_FEATURE === undefined) {
      publicConfigVars.ENABLE_WORKFLOWS_FEATURE = 'true';
    }

    if (process.env.TOOLJET_EDITION === 'cloud') {
      publicConfigVars.ENABLE_MARKETPLACE_DEV_MODE = 'false';
    } else {
      publicConfigVars.ENABLE_MARKETPLACE_DEV_MODE = process.env.ENABLE_MARKETPLACE_DEV_MODE || 'false';
    }

    // Always sent, resolved: the browser never sees a raw value it would have to guess about.
    const isolation = resolveCodeModeIsolation(process.env);
    publicConfigVars.CODE_MODE_ISOLATION = isolation.mode;
    publicConfigVars.CODE_MODE_STRICT_BINDINGS = isolation.strictBindings ? 'true' : 'false';
    // Blocking mode migrates before boot, so the migration banner never needs to ask.
    publicConfigVars.MIGRATION_ASYNC = String(isServerManagedMigrationMode());

    return { ...publicConfigVars, ...getMcpOAuthPublicConfig(process.env) };
  }

  private fetchDefaultConfig() {
    return [
      'TOOLJET_SERVER_URL',
      'RELEASE_VERSION',
      'GOOGLE_MAPS_API_KEY',
      'APM_VENDOR',
      'SENTRY_DNS',
      'SENTRY_DEBUG',
      'TOOLJET_HOST',
      'SUB_PATH',
      'LANGUAGE',
      'ENABLE_PRIVATE_APP_EMBED',
      'DISABLE_WEBHOOKS',
      'HIDE_ACCOUNT_SETUP_LINK',
      'ENABLE_WORKFLOW_SCHEDULING',
      'SSO_HUBSPOT_PORTAL_ID',
      'SSO_HUBSPOT_FORM_ID',
      'ENABLE_OTEL_FRONTEND',
      'OTEL_FRONTEND_FLUSH_INTERVAL_SECONDS',
      'TOOLJET_DB_DISABLE_BUILDER_EDIT',
      // ESM CDN the editor's in-browser build fetches packages from (default esm.sh); set a mirror when offline.
      'CODE_MODE_CDN_URL',
      'CODE_MODE_ISOLATION',
      'CODE_MODE_SANDBOX_URL',
      'CODE_MODE_STRICT_BINDINGS',
    ];
  }

  private fetchDefaultInstanceConfig() {
    return [
      INSTANCE_USER_SETTINGS.ALLOW_PERSONAL_WORKSPACE,
      INSTANCE_USER_SETTINGS.ENABLE_MULTIPLAYER_EDITING,
      INSTANCE_USER_SETTINGS.ENABLE_COMMENTS,
      INSTANCE_SYSTEM_SETTINGS.PASSWORD_ALLOWED_DOMAINS,
      INSTANCE_SYSTEM_SETTINGS.PASSWORD_RESTRICTED_DOMAINS,
      INSTANCE_SYSTEM_SETTINGS.ALLOWED_DOMAINS,
      INSTANCE_SYSTEM_SETTINGS.ENABLE_SIGNUP,
      INSTANCE_SYSTEM_SETTINGS.ENABLE_WORKSPACE_LOGIN_CONFIGURATION,
      INSTANCE_SYSTEM_SETTINGS.AUTOMATIC_SSO_LOGIN,
      INSTANCE_SYSTEM_SETTINGS.CUSTOM_LOGOUT_URL,
    ];
  }

  private fetchAllowedConfigFromEnv() {
    const whitelistedConfigVars = process.env.ALLOWED_CLIENT_CONFIG_VARS.split(',').map((envVar) => envVar.trim());

    return whitelistedConfigVars.filter((name) => !SECRET_CONFIG_VAR_PATTERN.test(name));
  }
}
