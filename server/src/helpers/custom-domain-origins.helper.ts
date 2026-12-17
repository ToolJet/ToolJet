import { DataSource } from 'typeorm';
import { Request } from 'express';

/**
 * Fetches live custom domain origins, each mapped to the workspace that owns it
 * (e.g., "https://app.company.com" -> "<workspace id>").
 *
 * Called by the CORS/CSRF checks and the realtime sockets.
 * Results are cached in-memory with a short TTL to avoid per-request DB queries.
 */
let _cachedOrigins: Map<string, string> | null = null;
let _cacheExpiry = 0;
const ORIGINS_CACHE_TTL_MS = 5_000; // 5s — tries Redis first, falls back to DB

export type CorsOriginsCache = { getOriginsMap(): Promise<Map<string, string> | null> };

/** Test hook: drops the in-memory origins cache. */
export function resetCustomDomainOriginsCache() {
  _cachedOrigins = null;
  _cacheExpiry = 0;
}

export async function fetchCustomDomainOrigins(
  dataSource: DataSource,
  logger: any,
  cacheService?: CorsOriginsCache
): Promise<Map<string, string>> {
  const now = Date.now();
  if (_cachedOrigins && now < _cacheExpiry) return _cachedOrigins;

  // Try Redis first
  if (cacheService) {
    try {
      const redisOrigins = await cacheService.getOriginsMap();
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
    const rows: { domain: string; organization_id: string }[] = await dataSource.query(
      `SELECT domain, organization_id FROM custom_domains WHERE status = 'active' AND ssl_status = 'active'`
    );
    const origins = new Map<string, string>();
    for (const row of rows) {
      origins.set(`https://${String(row.domain).toLowerCase()}`, row.organization_id);
    }
    _cachedOrigins = origins;
    _cacheExpiry = now + ORIGINS_CACHE_TTL_MS;
    logger.log(`Loaded ${origins.size} active custom domain origin(s) for CORS/CSRF check (DB fallback)`);
    return origins;
  } catch (error) {
    logger.error('Failed to fetch custom domains for CORS — all custom domain origins will be rejected:', error);
    return new Map<string, string>();
  }
}

/** The workspaces a request names: the tj-workspace-id header and the /api/switch/:id path. */
export function requestedWorkspaceIds(req: Request): string[] {
  const header = req.headers['tj-workspace-id'];
  const ids = (Array.isArray(header) ? header : [header]).filter((id): id is string => !!id);
  const switchTarget = /\/api\/switch\/([^/?#]+)/.exec(req.path ?? '')?.[1];
  if (switchTarget) ids.push(switchTarget);
  return ids;
}

const SESSION_PATH = /\/api\/session\/?$/;

/**
 * GET /api/session names its workspace through query params instead: `workspaceSlug` (slug or id) and
 * `appId` (an app's slug or id). Returns the workspaces they resolve to; empty for any other request.
 */
export async function sessionQueryWorkspaceIds(dataSource: DataSource, req: Request): Promise<string[]> {
  if (req.method !== 'GET' || !SESSION_PATH.test(req.path ?? '')) return [];
  const workspaceSlug = typeof req.query?.workspaceSlug === 'string' ? req.query.workspaceSlug : '';
  const appId = typeof req.query?.appId === 'string' ? req.query.appId : '';
  if (!workspaceSlug && !appId) return [];

  const rows: { organization_id: string }[] = await dataSource.query(
    `SELECT id AS organization_id FROM organizations WHERE $1 <> '' AND (slug = $1 OR id::text = $1)
     UNION
     SELECT a.organization_id FROM app_versions av JOIN apps a ON a.id = av.app_id WHERE $2 <> '' AND av.slug = $2
     UNION
     SELECT organization_id FROM apps WHERE $2 <> '' AND (slug = $2 OR id::text = $2)`,
    [workspaceSlug, appId]
  );
  return rows.map((row) => row.organization_id);
}
