import { isPublicOAuthProtocolPath, isMcpOAuthEnabled } from '@modules/mcp-oauth/http-security';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import { bootstrap as globalAgentBootstrap } from 'global-agent';
import { join } from 'path';
import helmet from 'helmet';
import * as fs from 'fs';
import { LicenseInitService } from '@modules/licensing/interfaces/IService';
import { TOOLJET_EDITIONS, getImportPath } from '@modules/app/constants';
import { ILicenseUtilService } from '@modules/licensing/interfaces/IUtilService';
import { getTooljetEdition } from '@helpers/utils.helper';
import { resolveCodeModeIsolation } from '@helpers/code-mode-isolation.helper';
import * as Sentry from '@sentry/nestjs';
import { isLlmKeyRequest } from '@otel/sanitize';
import { DataSource } from 'typeorm';
import { INestApplication, LoggerService } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { LoginCookieWsAdapter, loginCookieOriginMiddleware } from '@helpers/login-cookie-origin.helper';
import {
  ViewerIsolationDeps,
  membershipCheck,
  publicFilesForSandboxedPages,
  toolJetPageOpenerPolicy,
  viewerIsolationMiddleware,
} from '@helpers/viewer-isolation.helper';
import { AppsRepository } from '@modules/apps/repository';

/**
 * Creates a logger instance with a specific context
 */
export function createLogger(context: string) {
  return {
    log: (message: string, ...optionalParams: any[]) => {
      const timestamp = new Date().toISOString();
      console.log(`[${timestamp}] [${context}] ${message}`, ...optionalParams);
    },
    error: (message: string, error?: any) => {
      const timestamp = new Date().toISOString();
      console.error(`[${timestamp}] [${context}] ERROR: ${message}`, error);
    },
    warn: (message: string, ...optionalParams: any[]) => {
      const timestamp = new Date().toISOString();
      console.warn(`[${timestamp}] [${context}] WARN: ${message}`, ...optionalParams);
    },
  };
}

/**
 * Raw body buffer handler for request processing
 */
export function rawBodyBuffer(req: any, res: any, buf: Buffer, encoding: BufferEncoding) {
  if (buf && buf.length) {
    req.rawBody = buf.toString(encoding || 'utf8');
  }
}

/**
 * Handles licensing initialization for Enterprise Edition
 */
export async function handleLicensingInit(app: NestExpressApplication, logger: any) {
  const tooljetEdition = getTooljetEdition() as TOOLJET_EDITIONS;

  logger.log(`Current edition: ${tooljetEdition}`);

  if (tooljetEdition !== TOOLJET_EDITIONS.EE) {
    logger.log('Skipping licensing initialization for non-EE edition');
    return;
  }

  try {
    logger.log('Initializing Enterprise Edition licensing...');
    const importPath = await getImportPath(false, tooljetEdition);
    const { LicenseUtilService } = await import(`${importPath}/licensing/util.service`);

    const licenseInitService = app.get<LicenseInitService>(LicenseInitService);
    const licenseUtilService = app.get<ILicenseUtilService>(LicenseUtilService);

    logger.log('Calling license initialization service...');
    await licenseInitService.init();
    logger.log('✅ License initialization completed');

    logger.log('Loading license configuration...');
    const License = await import(`${importPath}/licensing/configs/License`);
    const license = License.default;

    logger.log('Validating hostname and subpath...');
    licenseUtilService.validateHostnameSubpath(license.Instance()?.domains);
    logger.log(`✅ License validation completed`);
  } catch (error) {
    logger.error('❌ Failed to initialize licensing:', error);
    throw error;
  }
}

/**
 * Re-points sample data sources when their connection settings changed since the last start.
 * Non-fatal. If the restricted role can't be set up, sample SQL is disabled; `npm run db:sample:reset` forces a sync.
 */
export async function handleSampleDataSourceSync(app: NestExpressApplication, logger: LoggerService) {
  try {
    const importPath = await getImportPath(false, getTooljetEdition() as TOOLJET_EDITIONS);
    const { SampleDataSourceService } = await import(`${importPath}/data-sources/services/sample-ds.service`);
    const updated = await app.get(SampleDataSourceService).syncSampleDataSources();
    logger.log(updated ? '✅ Sample data sources updated' : '✅ Sample data sources up to date');
  } catch (error) {
    logger.error('Failed to sync sample data source credentials:', error);
  }
}

export async function warnIfDatabaseSuperuser(app: NestExpressApplication, logger: LoggerService) {
  try {
    const [{ is_superuser }] = await app
      .get(DataSource)
      .query("SELECT current_setting('is_superuser') AS is_superuser");
    if (is_superuser === 'on') {
      logger.warn('Application database user has superuser rights; a least-privilege user is recommended');
    }
  } catch (error) {
    logger.error('Could not check application database user privileges:', error);
  }
}

/**
 * Applies OTEL middleware to Express app
 * Note: The OTEL SDK is started at import time in src/otel/tracing.ts
 * This function only applies the middleware after the app is created
 */
export async function initializeOtel(app: NestExpressApplication, logger: any) {
  // Check if OTEL is enabled
  if (process.env.ENABLE_OTEL !== 'true') {
    if (process.env.OTEL_LOG_LEVEL === 'debug') {
      logger.log('⏭️ OTEL disabled (ENABLE_OTEL not set to true)');
    }
    return;
  }

  try {
    const tooljetEdition = getTooljetEdition() as TOOLJET_EDITIONS;

    if (tooljetEdition !== TOOLJET_EDITIONS.EE && tooljetEdition !== TOOLJET_EDITIONS.Cloud) {
      if (process.env.OTEL_LOG_LEVEL === 'debug') {
        logger.log('⏭️ OTEL skipped - not Enterprise or Cloud edition');
      }
      return;
    }

    if (process.env.OTEL_LOG_LEVEL === 'debug') {
      logger.log('✅ OpenTelemetry middleware applied successfully');
      logger.log('   - SDK: Already started at import time');
      logger.log('   - Tracing: Enabled');
      logger.log('   - Metrics: Enabled');
      logger.log('   - Auto-instrumentation: Active');
    }
  } catch (error) {
    logger.error('❌ Failed to initialize OpenTelemetry:', error);
    // Don't throw - observability should never break the app
  }
}

export async function initializeEnvConfigRegistry(app: NestExpressApplication, logger?: any) {
  if (!logger) {
    logger = createLogger('EnvConfigRegistry');
  }
  try {
    const tooljetEdition = getTooljetEdition() as TOOLJET_EDITIONS;

    if (tooljetEdition !== TOOLJET_EDITIONS.EE) {
      logger.log('Skipping environment config registry initialization for non-EE edition');
      return;
    }

    logger.log('Initializing environment config registry...');
    const importPath = await getImportPath(false, tooljetEdition);
    const { OrganizationEnvUtilService } = await import(`${importPath}/organization-env/util.service`);

    const orgEnvUtilService = app.get(OrganizationEnvUtilService, { strict: false });
    await orgEnvUtilService.initialize();
    logger.log('✅ Environment config registry initialized successfully');

    try {
      const { LoginConfigsService } = await import(`${importPath}/login-configs/service`);
      const loginConfigsService = app.get(LoginConfigsService, { strict: false });
      await loginConfigsService.autoEnableEnvConfigs();
      logger.log('✅ Auto-enabled env-managed SSO providers where eligible');
    } catch (error) {
      // Never let an auto-enable failure block app startup — env-config staying off just
      // means an admin toggles it manually, same as before this existed.
      logger.error('❌ Failed to auto-enable env-managed SSO providers:', error);
    }
  } catch (error) {
    logger.error('❌ Failed to initialize environment config registry:', error);
    throw error;
  }
}

/**
 * Replaces subpath placeholders in static assets
 */
export function replaceSubpathPlaceHoldersInStaticAssets(logger: any) {
  logger.log('Starting subpath placeholder replacement...');

  const buildDir = join(__dirname, '../../../../', 'frontend/build');

  // Get all files that need subpath replacement
  // index.html is always present, runtime/main files may have contenthash in production
  const allFiles = fs.readdirSync(buildDir);
  const filesToReplaceAssetPath = [
    'index.html',
    ...allFiles.filter((f) => /^runtime(\.[a-f0-9]+)?\.js$/.test(f)),
    ...allFiles.filter((f) => /^main(\.[a-f0-9]+)?\.js$/.test(f)),
  ];

  logger.log(`Files to process: ${filesToReplaceAssetPath.join(', ')}`);

  for (const fileName of filesToReplaceAssetPath) {
    try {
      const file = join(buildDir, fileName);
      logger.log(`Processing file: ${fileName}`);

      let newValue = process.env.SUB_PATH;

      if (process.env.SUB_PATH === undefined) {
        newValue = fileName === 'index.html' ? '/' : '';
        logger.log(`Using default value for ${fileName}: "${newValue}"`);
      } else {
        logger.log(`Using SUB_PATH value for ${fileName}: "${newValue}"`);
      }

      if (!fs.existsSync(file)) {
        logger.warn(`File not found: ${file}`);
        continue;
      }

      const data = fs.readFileSync(file, { encoding: 'utf8' });
      const result = data
        .replace(/__REPLACE_SUB_PATH__\/api/g, join(newValue, '/api'))
        .replace(/__REPLACE_SUB_PATH__/g, newValue);

      fs.writeFileSync(file, result, { encoding: 'utf8' });
      logger.log(`✅ Successfully processed: ${fileName}`);
    } catch (error) {
      logger.error(`❌ Failed to process ${fileName}:`, error);
    }
  }

  logger.log('✅ Subpath placeholder replacement completed');
}

export function initSentry(logger: any, configService: ConfigService) {
  if (configService.get<string>('APM_VENDOR') !== 'sentry') return;

  logger.log('Initializing Sentry...');
  // Sentry initialization logic here
  try {
    Sentry.init({
      dsn: configService.get<string>('SENTRY_DNS'),
      environment: configService.get<string>('NODE_ENV') || 'development',
      debug: !!configService.get<string>('SENTRY_DEBUG'),
      sendDefaultPii: true,
      beforeSend(event) {
        if (isLlmKeyRequest(event.request?.url)) delete event.request.data;
        return event;
      },
      // OTel SDK (otel/tracing.ts) owns tracing; else Sentry double-registers spans, splits every trace in two.
      skipOpenTelemetrySetup: true,
    });
  } catch (error) {
    logger.error('❌ Failed to set Sentry options:', error);
  }
  logger.log('✅ Sentry initialization completed');
}

/**
 * Fetches active custom domain origins from the database.
 * Returns a Set of allowed origins (e.g., "https://app.company.com").
 *
 * Called on every non-GET request (CSRF check) and every CORS preflight.
 * Results are cached in-memory with a short TTL to avoid per-request DB queries.
 */
let _cachedOrigins: Set<string> | null = null;
let _cacheExpiry = 0;
const ORIGINS_CACHE_TTL_MS = 5_000; // 5s — tries Redis first, falls back to DB

type CorsOriginsCache = { getOriginsSet(): Promise<Set<string> | null> };

function tryGetCacheService(app: NestExpressApplication): CorsOriginsCache | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { CustomDomainCacheService } = require('@modules/custom-domains/cache.service');
    return app.get(CustomDomainCacheService, { strict: false }) ?? null;
  } catch {
    return null;
  }
}

async function fetchCustomDomainOrigins(
  dataSource: DataSource,
  logger: any,
  cacheService?: CorsOriginsCache
): Promise<Set<string>> {
  const now = Date.now();
  if (_cachedOrigins && now < _cacheExpiry) return _cachedOrigins;

  // Try Redis first
  if (cacheService) {
    try {
      const redisOrigins = await cacheService.getOriginsSet();
      if (redisOrigins) {
        _cachedOrigins = redisOrigins;
        _cacheExpiry = now + ORIGINS_CACHE_TTL_MS;
        return redisOrigins;
      }
    } catch {
      // Redis failed — fall through to DB
    }
  }

  // Fallback: query DB directly
  try {
    const rows: { domain: string }[] = await dataSource.query(
      `SELECT domain FROM custom_domains WHERE status = 'active' AND ssl_status = 'active'`
    );
    const origins = new Set<string>();
    for (const row of rows) {
      origins.add(`https://${row.domain}`);
    }
    _cachedOrigins = origins;
    _cacheExpiry = now + ORIGINS_CACHE_TTL_MS;
    logger.log(`Loaded ${origins.size} active custom domain origin(s) for CORS/CSRF check (DB fallback)`);
    return origins;
  } catch (error) {
    logger.error('Failed to fetch custom domains for CORS — all custom domain origins will be rejected:', error);
    return new Set<string>();
  }
}

/**
 * What the enterprise edition serves ahead of every other middleware, on hosts and paths of its own. It has to come before
 * session handling and helmet, whose headers don't apply there. Nothing happens on an edition without it.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The active custom domain of the workspace that owns one app, as origins. Read only; an unknown app has none. Never
 * another workspace's domain: a per-app frame trusts only its own workspace's pages.
 */
export async function fetchAppWorkspaceDomainOrigins(
  dataSource: DataSource,
  appId: string,
  logger: any
): Promise<string[]> {
  if (!UUID.test(appId ?? '')) return [];
  try {
    const rows: { domain: string }[] = await dataSource.query(
      `SELECT cd.domain FROM custom_domains cd JOIN apps a ON a.organization_id = cd.organization_id
       WHERE a.id = $1 AND cd.status = 'active' AND cd.ssl_status = 'active'`,
      [appId]
    );
    return rows.map((row) => `https://${String(row.domain).toLowerCase()}`);
  } catch (error) {
    logger.error?.("Failed to read the app's workspace domain for its frame; only TOOLJET_HOST is trusted:", error);
    return [];
  }
}

/**
 * What the enterprise edition serves ahead of every other middleware, on hosts and paths of its own. It has to come before
 * session handling and helmet, whose headers don't apply there. Nothing happens on an edition without it.
 */
export async function setupEditionEarlyRoutes(app: NestExpressApplication, configService: ConfigService, logger: any) {
  let middleware;
  try {
    const importPath = await getImportPath();
    const { codeFrameMiddleware } = await import(`${importPath}/code-page-security/frame-route`);
    const isolation = resolveCodeModeIsolation(process.env);
    for (const { level, text } of isolation.messages) {
      if (level === 'error') logger.error?.(text);
      else logger.warn?.(text);
    }
    middleware = codeFrameMiddleware({
      isolation: isolation.mode,
      sandboxUrl: configService.get<string>('CODE_MODE_SANDBOX_URL'),
      tooljetHost: configService.get<string>('TOOLJET_HOST'),
      subPath: configService.get<string>('SUB_PATH'),
      allowedParents: async (appId: string) => {
        const tooljetHost = configService.get<string>('TOOLJET_HOST')?.replace(/\/+$/, '').toLowerCase();
        const custom =
          configService.get<string>('ENABLE_CUSTOM_DOMAINS') === 'true'
            ? await fetchAppWorkspaceDomainOrigins(app.get<DataSource>(DataSource), appId, logger)
            : [];
        return [tooljetHost, ...custom].filter(Boolean);
      },
      logger,
    });
  } catch (error) {
    // The community edition has no frame route: nothing to serve. Anything else (a stale server/ee, a bad setting) is
    // a failure to report: the frame then doesn't load, which keeps app code off the page, but nobody would know why.
    const missing = error?.code === 'MODULE_NOT_FOUND' && String(error?.message ?? '').includes('code-page-security');
    if (!missing)
      logger.error?.("Code mode: the isolated frame's route failed to start; apps won't load isolated:", error);
    return;
  }
  app.use(middleware);
}

/**
 * Ignores the login cookie on requests from pages other than ToolJet's own: a sandboxed page (null origin) or another
 * site. Runs on every setup and every method. The request is then handled as signed out, not rejected, so public apps
 * still work there. Allowed origins are the same as for CORS. See `login-cookie-origin.helper.ts`.
 * Also sets the WebSocket adapter, which applies the same check to every handshake.
 */
export function setupLoginCookieOriginCheck(app: NestExpressApplication, configService: ConfigService) {
  const logger = createLogger('LoginCookieOriginCheck');
  const tooljetHost = configService.get<string>('TOOLJET_HOST')?.replace(/\/+$/, '');
  const corsWildcard = configService.get<string>('ENABLE_CORS') === 'true';
  let dataSource: DataSource | null = null;
  let cacheService: CorsOriginsCache | null = null;

  const isAllowedOrigin = async (origin: string): Promise<boolean> => {
    if (corsWildcard || origin === tooljetHost) return true;
    if (!dataSource) dataSource = app.get(DataSource);
    if (!cacheService) cacheService = tryGetCacheService(app);
    const customDomains = await fetchCustomDomainOrigins(dataSource, logger, cacheService ?? undefined);
    return customDomains.has(origin);
  };

  app.use(loginCookieOriginMiddleware(isAllowedOrigin));
  app.useWebSocketAdapter(new LoginCookieWsAdapter(app, isAllowedOrigin));
}

/**
 * Serves a public app's viewer page sandboxed (null origin) unless the person opening it is a signed-in member of the
 * app's workspace, and cuts ToolJet's other pages off from whatever opened them. Register after the security headers:
 * it adds to helmet's CSP, replaces its opener policy and sets its own Cache-Control. In development the frontend dev
 * server serves the HTML, so it asks `/api/viewer-isolation` instead.
 */
export function setupViewerIsolation(app: NestExpressApplication, configService: ConfigService) {
  const subPath = configService.get<string>('SUB_PATH') || '';
  const deps = viewerIsolationDeps(app, configService.get<string>('SECRET_KEY_BASE'));
  const prefix = subPath.replace(/^\/+|\/+$/g, '');
  const devEndpoint =
    process.env.NODE_ENV === 'production' ? undefined : `${prefix ? `/${prefix}` : ''}/api/viewer-isolation`;
  app.use(viewerIsolationMiddleware(deps, { subPath, devEndpoint }));
  app.use(publicFilesForSandboxedPages(`${prefix ? `/${prefix}` : ''}/api/`));
  app.use(toolJetPageOpenerPolicy({ subPath, apiPrefix: `${prefix ? `/${prefix}` : ''}/api/` }));
}

/**
 * What the decision reads from the database: the app's workspace and public flag, with the lookup the session check
 * uses (not the whole app, which every page load would otherwise load), and whether the login is a live member's.
 */
export function viewerIsolationDeps(app: INestApplication, secret: string): ViewerIsolationDeps {
  return {
    findApp: (slug) => app.get(AppsRepository, { strict: false }).retrieveAppDataUsingSlug(slug),
    isMember: membershipCheck(app.get(DataSource), secret),
  };
}

/**
 * Middleware that validates the Origin header on mutation requests when custom domains are enabled.
 *
 * With custom domains, cookies must use SameSite=None, which means any site can send
 * authenticated cross-site POST/DELETE requests. While CORS blocks reading responses,
 * it doesn't block sending requests — and form POSTs with urlencoded content bypass
 * CORS preflight entirely.
 *
 * This middleware rejects mutation requests whose Origin doesn't match TOOLJET_HOST
 * or an active custom domain.
 */
export function setupCsrfOriginCheck(app: NestExpressApplication, configService: ConfigService) {
  if (configService.get<string>('ENABLE_CUSTOM_DOMAINS') !== 'true') return;
  if (configService.get<string>('ENABLE_CORS') === 'true') return;

  const logger = createLogger('CsrfOriginCheck');
  const tooljetHost = configService.get<string>('TOOLJET_HOST')?.replace(/\/+$/, '');
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
  const subpath = (configService.get<string>('SUB_PATH') || '').replace(/^\/+|\/+$/g, '');
  // These paths use non-cookie auth (API keys, SAML assertions, webhook signatures)
  // and don't need Origin checks.
  const exemptPrefixes = [
    '/health',
    '/api/health',
    '/jobs',
    '/api/v2/webhooks/',
    '/api/organization/payment/webhooks',
    '/api/scim/',
    '/api/ext/',
    '/api/sso/saml/',
    '/api/oauth/saml/',
    // IdP form posts still use assertion authentication when ToolJet is mounted
    // below a subpath. Do not subject those callbacks to browser-session CSRF.
    ...(subpath ? [`/${subpath}/api/sso/saml/`, `/${subpath}/api/oauth/saml/`] : []),
  ];

  let dataSource: DataSource | null = null;
  let cacheService: CorsOriginsCache | null = null;

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (safeMethods.has(req.method)) return next();
    if (
      isMcpOAuthEnabled(configService.get('TOOLJET_EDITION'), configService.get('MCP_OAUTH_ENABLED')) &&
      isPublicOAuthProtocolPath(req.path, configService.get('SUB_PATH'))
    )
      return next();
    if (exemptPrefixes.some((p) => req.path === p || req.path.startsWith(p))) return next();

    // A sandboxed page (the isolated viewer): setupLoginCookieOriginCheck has already removed its login cookie, so it
    // can only act as a signed-out visitor and there is nothing to forge.
    if (req.headers.origin === 'null') return next();

    let origin = req.headers.origin as string | undefined;
    if (!origin && req.headers.referer) {
      try {
        origin = new URL(req.headers.referer as string).origin;
      } catch {
        // malformed referer — treat as no origin
      }
    }
    if (!origin) {
      // No Origin header. Normal for server-to-server, cURL, Postman.
      // But if the browser sent Sec-Fetch-Site: cross-site, this is a browser
      // request with a stripped/null Origin — block it.
      const secFetchSite = req.headers['sec-fetch-site'] as string | undefined;
      if (secFetchSite === 'cross-site') {
        logger.warn(`Blocked cross-site mutation ${req.method} ${req.path} with no Origin`);
        return res.status(403).json({ statusCode: 403, message: 'Origin not allowed' });
      }
      return next();
    }

    if (origin === tooljetHost) return next();

    if (!dataSource) dataSource = app.get(DataSource);
    if (!cacheService) cacheService = tryGetCacheService(app);
    fetchCustomDomainOrigins(dataSource, logger, cacheService ?? undefined)
      .then((allowed) => {
        if (allowed.has(origin!)) return next();
        logger.warn(`Blocked mutation ${req.method} ${req.path} from origin: ${origin}`);
        res.status(403).json({ statusCode: 403, message: 'Origin not allowed' });
      })
      .catch((err) => {
        logger.error(`CSRF origin check DB error — blocking request: ${err.message}`);
        res.status(403).json({ statusCode: 403, message: 'Origin not allowed' });
      });
  });
}

/**
 * Sets up security headers including CORS and CSP
 */
export function setSecurityHeaders(app: NestExpressApplication, configService: ConfigService, logger: any) {
  logger.log('Setting up security headers...');

  try {
    const tooljetHost = configService.get<string>('TOOLJET_HOST')?.replace(/\/+$/, '');
    const host = new URL(tooljetHost);
    const domain = host.hostname;
    const corsWildcard = configService.get<string>('ENABLE_CORS') === 'true';

    logger.log(`Configuring CORS for domain: ${domain}`);
    logger.log(`CORS wildcard enabled: ${corsWildcard}`);

    // Lazily capture the DataSource so we can query custom_domains on each request
    let dataSource: DataSource | null = null;
    const getDataSource = (): DataSource => {
      if (!dataSource) {
        dataSource = app.get<DataSource>(DataSource);
      }
      return dataSource;
    };

    let cacheService: CorsOriginsCache | null = null;

    // Browser MCP clients need public, cookie-free token/registration endpoints. Keep the
    // workspace browser API's existing CORS policy and credential handling separate.
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (
        !isMcpOAuthEnabled(configService.get('TOOLJET_EDITION'), configService.get('MCP_OAUTH_ENABLED')) ||
        !isPublicOAuthProtocolPath(req.path, configService.get('SUB_PATH'))
      )
        return next();
      res.setHeader('Access-Control-Allow-Origin', '*');
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        return res.status(204).end();
      }
      next();
    });

    // Enable CORS with a dynamic origin function
    app.enableCors({
      origin: (requestOrigin: string | undefined, callback: (err: Error | null, allow?: boolean | string) => void) => {
        // Allow requests with no origin (same-origin, server-to-server, curl, etc.)
        if (!requestOrigin) {
          return callback(null, true);
        }

        // A sandboxed page (the isolated viewer of a public app). Its login cookie is removed before any guard reads it
        // (setupLoginCookieOriginCheck), so it reads exactly what a signed-out visitor can.
        if (requestOrigin === 'null') {
          return callback(null, true);
        }

        // If ENABLE_CORS is true, allow all origins
        if (corsWildcard) {
          return callback(null, true);
        }

        // Always allow the default TOOLJET_HOST origin
        if (requestOrigin === tooljetHost) {
          return callback(null, true);
        }

        // Check custom domains (Redis/DB)
        if (!cacheService) cacheService = tryGetCacheService(app);

        fetchCustomDomainOrigins(getDataSource(), logger, cacheService ?? undefined)
          .then((allowedOrigins) => {
            if (allowedOrigins.has(requestOrigin)) {
              return callback(null, true);
            }

            logger.warn(`CORS: Rejected origin ${requestOrigin}`);
            return callback(null, false);
          })
          .catch((error) => {
            logger.error('CORS origin check failed, falling back to deny:', error);
            return callback(null, false);
          });
      },
      credentials: true,
      maxAge: 86400,
      // The action confirmation grant is read by the frontend when it is on another origin (development).
      exposedHeaders: ['X-SSO-Info-Updated', 'tj-action-confirmation-grant'],
    });

    // Get CSP whitelisted domains
    const cspWhitelistedDomains = configService.get<string>('CSP_WHITELISTED_DOMAINS')?.split(',') || [];
    logger.log(`CSP whitelisted domains: ${cspWhitelistedDomains.join(', ')}`);

    // Configure Helmet
    app.use(
      helmet({
        contentSecurityPolicy: {
          useDefaults: true,
          directives: {
            upgradeInsecureRequests: null,
            'img-src': ['*', 'data:', 'blob:'],
            'script-src': [
              'maps.googleapis.com',
              'storage.googleapis.com',
              'apis.google.com',
              'accounts.google.com',
              "'self'",
              "'unsafe-inline'",
              "'unsafe-eval'",
              'blob:',
              'https://unpkg.com/@babel/standalone@7.17.9/babel.min.js',
              'https://unpkg.com/react@16.7.0/umd/react.production.min.js',
              'https://unpkg.com/react-dom@16.7.0/umd/react-dom.production.min.js',
              'cdn.skypack.dev',
              'cdn.jsdelivr.net',
              'https://esm.sh',
              'www.googletagmanager.com',
            ].concat(cspWhitelistedDomains),
            'object-src': ["'self'", 'data:'],
            'media-src': ["'self'", 'data:', 'blob:'],
            'default-src': [
              'maps.googleapis.com',
              'storage.googleapis.com',
              'apis.google.com',
              'accounts.google.com',
              '*.sentry.io',
              "'self'",
              'blob:',
              'www.googletagmanager.com',
            ].concat(cspWhitelistedDomains),
            'connect-src': ['ws://' + domain, "'self'", '*', 'data:'],
            'frame-ancestors': ['*'],
            'frame-src': ['*'],
          },
        },
        frameguard: configService.get<string>('DISABLE_APP_EMBED') !== 'true' ? false : { action: 'deny' },
        hidePoweredBy: true,
        referrerPolicy: {
          policy: 'no-referrer',
        },
      })
    );

    logger.log(`Frame embedding ${configService.get('DISABLE_APP_EMBED') !== 'true' ? 'enabled' : 'disabled'}`);

    const subPath = configService.get<string>('SUB_PATH');

    // Custom headers middleware
    app.use((req, res, next) => {
      res.setHeader('Permissions-Policy', 'geolocation=(self), camera=(self), microphone=(self)');
      res.setHeader('X-Powered-By', 'ToolJet');

      // Cache strategy:
      //  - API responses: never cache (dynamic data)
      //  - Static assets (js, css, images, fonts): cache forever (filenames include content hashes,
      //    so a new deployment produces new filenames and the old cached files are simply unused)
      //  - SPA routes & index.html: always revalidate with the server. index.html is the entry point
      //    that references chunk filenames — if it's stale, the browser requests old chunks that no
      //    longer exist, causing ChunkLoadError and a stuck loading screen.
      if (req.path.startsWith(`${subPath || '/'}api/`)) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      } else if (/\.\w{2,}$/.test(req.path) && !/\.html?$/.test(req.path)) {
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      } else {
        res.setHeader('Cache-Control', 'no-cache');
      }

      return next();
    });

    logger.log('✅ Security headers configured successfully');
  } catch (error) {
    logger.error('❌ Failed to configure security headers:', error);
    throw error;
  }
}

/**
 * Builds the application version string
 */
export function buildVersion(logger: any): string {
  try {
    logger.log('Reading version from .version file...');
    const rawVersion = fs.readFileSync('./.version', 'utf8').trim();
    logger.log(`Raw version: ${rawVersion}`);

    const ltsRegex = /-lts$/i;
    const edition = getTooljetEdition();

    let version: string;
    if (ltsRegex.test(rawVersion)) {
      // Extract base version (everything before -lts)
      const baseVersion = rawVersion.replace(ltsRegex, '');
      // Construct: baseVersion-edition-lts
      version = `${baseVersion}-${edition}-lts`;
      logger.log(`LTS version detected. Built version: ${version}`);
    } else {
      // Current implementation: version-edition
      version = `${rawVersion}-${edition}`;
      logger.log(`Standard version. Built version: ${version}`);
    }

    return version;
  } catch (error) {
    logger.error('❌ Failed to build version:', error);
    throw error;
  }
}

/**
 * Sets up global agent for HTTP proxy if configured
 */
export function setupGlobalAgent() {
  const logger = createLogger('GlobalAgent');

  if (process.env.TOOLJET_HTTP_PROXY) {
    logger.log(`Setting up global HTTP proxy: ${process.env.TOOLJET_HTTP_PROXY}`);
    process.env['GLOBAL_AGENT_HTTP_PROXY'] = process.env.TOOLJET_HTTP_PROXY;
    globalAgentBootstrap();
    logger.log('✅ Global HTTP proxy configured');
  } else {
    logger.log('No HTTP proxy configured');
  }
}

/**
 * Logs startup information
 */
export function logStartupInfo(configService: ConfigService, logger: any) {
  const tooljetHost = configService.get<string>('TOOLJET_HOST');
  const subPath = configService.get<string>('SUB_PATH');
  const corsEnabled = configService.get('ENABLE_CORS') === 'true';
  const edition = getTooljetEdition();
  const version = globalThis.TOOLJET_VERSION;

  logger.log('='.repeat(60));
  logger.log('🚀 TOOLJET APPLICATION STARTED SUCCESSFULLY');
  logger.log('='.repeat(60));
  logger.log(`Edition: ${edition}`);
  logger.log(`Version: ${version}`);
  logger.log(`Host: ${tooljetHost}${subPath || ''}`);
  logger.log(`Subpath: ${subPath || 'None'}`);
  logger.log(`CSP Whitelisted Domains: ${configService.get('CSP_WHITELISTED_DOMAINS') || 'None'}`);
  logger.log(`CORS Enabled: ${corsEnabled}`);
  logger.log(`global HTTP proxy: ${configService.get<string>('TOOLJET_HTTP_PROXY') || 'Not configured'}`);
  logger.log(`Frame embedding: ${configService.get<string>('DISABLE_APP_EMBED') !== 'true' ? 'enabled' : 'disabled'}`);
  logger.log(`Metrics Enabled: ${configService.get('ENABLE_METRICS') === 'true'}`);

  const otelEnabled = configService.get('ENABLE_OTEL') === 'true';
  logger.log(`OpenTelemetry: ${otelEnabled ? 'Enabled' : 'Disabled'}`);
  if (otelEnabled) {
    logger.log(`  - Tracing: ${otelEnabled ? 'Active' : 'Inactive'}`);
    logger.log(`  - Metrics: ${otelEnabled ? 'Active' : 'Inactive'}`);
    logger.log(`  - App Metrics: ${otelEnabled ? 'Active' : 'Inactive'}`);
  }

  logger.log(`Environment: ${configService.get<string>('NODE_ENV') || 'development'}`);
  logger.log(`Port: ${configService.get<string>('PORT') || 3000}`);
  logger.log(`Listen Address: ${configService.get<string>('LISTEN_ADDR') || '::'}`);
  logger.log('='.repeat(60));
  logger.log(
    `Custom ORM logger: ${configService.get<string>('DISABLE_CUSTOM_QUERY_LOGGING') !== 'true' ? 'enabled' : 'disabled'}`
  );
  logger.log(
    `Custom ORM logger logging level: ${configService.get<string>('CUSTOM_QUERY_LOGGING_LEVEL') || 'Not - configured'}`
  );
  logger.log(`ORM logging level: ${configService.get<string>('ORM_LOGGING') || 'Not - configured'}`);
  logger.log(
    `ORM Slow Query logging threshold in ms: ${configService.get<string>('ORM_SLOW_QUERY_LOGGING_THRESHOLD') || 'Not - configured'}`
  );
  logger.log(`Metrics Enabled: ${configService.get('ENABLE_METRICS') === 'true'}`);
  logger.log('='.repeat(60));
}

// Inside the Kubernetes default 30s grace period, so we exit before the kubelet's SIGKILL.
export const SHUTDOWN_TIMEOUT_MS = 20_000;

/** Runs `shutdown` once per process, then exits with its code; exits 1 if it outlasts `timeoutMs`. */
export function onceWithDeadline(
  shutdown: (signal: string) => Promise<number>,
  exit: (code: number) => void,
  timeoutMs = SHUTDOWN_TIMEOUT_MS
): (signal: string) => void {
  let started = false;
  return (signal) => {
    // tini -g and each npm in the start chain all deliver the same SIGTERM.
    if (started) return;
    started = true;
    setTimeout(() => exit(1), timeoutMs).unref();
    shutdown(signal).then(exit, () => exit(1));
  };
}

/**
 * Logs shutdown information
 */
export function logShutdownInfo(signal: string, logger: any) {
  logger.log('='.repeat(60));
  logger.log(`🛑 ${signal} SIGNAL RECEIVED - SHUTTING DOWN`);
  logger.log('='.repeat(60));
  logger.log('Gracefully closing application...');
}
