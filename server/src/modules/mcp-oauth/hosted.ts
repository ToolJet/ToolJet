import { createHash, createHmac } from 'crypto';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuthFailure, trustedUrl } from './protocol';
import { sealRefreshRetry, openRefreshRetry } from './refresh-retry';

export interface HostedInstance {
  id: string;
  url: string;
  exchangeSecret: string;
}
export type HostedParameters = Record<string, string>;

export function installationUrl(input: unknown): string {
  if (typeof input !== 'string' || input.length > 2048)
    throw new OAuthFailure('invalid_request', 'Invalid instance URL');
  const url = trustedUrl(input.trim());
  if (url.search) throw new OAuthFailure('invalid_request', 'Use the installation URL without query parameters');
  return url.href.replace(/\/$/, '');
}

const registryCache = new WeakMap<ConfigService, { raw: string; serviceKey: string; entries: HostedInstance[] }>();

// Entries are provisioned by the operator. Browser input can only select an exact entry.
export function hostedInstances(config: ConfigService): HostedInstance[] {
  if (config.get<string>('TOOLJET_EDITION')?.toLowerCase() !== 'cloud') return [];
  const raw = config.get<string>('MCP_OAUTH_HOSTED_INSTANCES');
  if (!raw) return [];
  const serviceKey = config.get<string>('MCP_OAUTH_EXCHANGE_SECRET');
  const cached = registryCache.get(config);
  if (cached?.raw === raw && cached.serviceKey === serviceKey) return cached.entries;
  const rows: unknown = JSON.parse(raw);
  if (!Array.isArray(rows)) throw new Error('Invalid MCP_OAUTH_HOSTED_INSTANCES');
  const ids = new Set<string>();
  const urls = new Set<string>();
  const secrets = new Set([serviceKey]);
  const entries = rows.map((row) => {
    if (
      !row ||
      typeof row.id !== 'string' ||
      !/^[a-z0-9][a-z0-9-]{0,62}$/.test(row.id) ||
      typeof row.exchangeSecret !== 'string' ||
      row.exchangeSecret.length < 32
    )
      throw new Error('Invalid hosted MCP instance configuration');
    const url = installationUrl(row.url);
    if (ids.has(row.id) || urls.has(url) || secrets.has(row.exchangeSecret))
      throw new Error('Hosted MCP instances require unique IDs, URLs and secrets');
    ids.add(row.id);
    urls.add(url);
    secrets.add(row.exchangeSecret);
    return { id: row.id, url, exchangeSecret: row.exchangeSecret };
  });
  registryCache.set(config, { raw, serviceKey, entries });
  return entries;
}

export const instanceResource = (base: string, instance: HostedInstance) => base + '/instances/' + instance.id;
export const pkceChallenge = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');
const derive = (key: string, use: string, value: string) =>
  createHmac('sha256', key)
    .update('tooljet-hosted-mcp-v1\0')
    .update(use)
    .update('\0')
    .update(value)
    .digest('base64url');

export function hostedClient(key: string, clientId: string) {
  return {
    id: HOSTED_CLIENT_PREFIX + derive(key, 'client-id', clientId),
    secret: derive(key, 'client-auth', clientId),
  };
}
export const upstreamVerifier = (key: string, capsule: string) => derive(key, 'upstream-pkce', capsule);

export const HOSTED_CLIENT_PREFIX = 'tj_hosted_';
const CODE_BINDING_SECONDS = 720;
export const HOSTED_PREFIX = {
  code: 'tj_hosted_code_',
  access: 'tj_oauth_at_hosted1_',
  refresh: 'tj_oauth_rt_hosted1_',
};
export type HostedKind = keyof typeof HOSTED_PREFIX;
export interface HostedBinding {
  instance: string;
  generation: string;
  client: string;
  resourceHash: string;
  scope: string;
  expires: number;
  credential?: string;
  challenge?: string;
  redirectHash?: string;
}
export function sealHosted(config: ConfigService, kind: HostedKind, binding: HostedBinding): string {
  const key = derive(config.get<string>('SECRET_KEY_BASE'), 'credential', kind);
  return HOSTED_PREFIX[kind] + sealRefreshRetry(key, kind, binding);
}
export function openHosted(config: ConfigService, kind: HostedKind, value: string, forRevocation = false) {
  const key = derive(config.get<string>('SECRET_KEY_BASE'), 'credential', kind);
  const binding = openRefreshRetry(key, kind, value.slice(HOSTED_PREFIX[kind].length)) as HostedBinding | undefined;
  const instance =
    binding &&
    hostedInstances(config).find(
      (row) => row.id === binding.instance && binding.generation === derive(row.exchangeSecret, 'installation', row.url)
    );
  if (
    !value.startsWith(HOSTED_PREFIX[kind]) ||
    !instance ||
    !binding ||
    (!forRevocation && binding.expires <= Date.now())
  )
    throw new OAuthFailure(
      kind === 'access' ? 'invalid_token' : 'invalid_grant',
      'Connection expired or unavailable',
      kind === 'access' ? 401 : 400
    );
  return { binding, instance };
}

// Isolate slow installations before they can occupy the shared MCP exchange pool.
const inFlight = new Map<string, number>();
const retryAfter = new Map<string, number>();
const MAX_INSTANCE_REQUESTS = 8;
const INSTANCE_TIMEOUT_MS = 6000;
export async function hostedPost(
  instance: HostedInstance,
  endpoint: 'hosted/requests' | 'token' | 'revoke' | 'exchange',
  body: Record<string, unknown>,
  serviceAuth = false
): Promise<Record<string, unknown>> {
  const form = endpoint === 'token' || endpoint === 'revoke';
  const pending = inFlight.get(instance.id) || 0;
  if (pending >= MAX_INSTANCE_REQUESTS || (retryAfter.get(instance.id) || 0) > Date.now())
    throw new OAuthFailure('temporarily_unavailable', 'The instance is busy. Please retry shortly.', 503);
  inFlight.set(instance.id, pending + 1);
  let response: Response;
  try {
    response = await fetch(instance.url + '/api/mcp-oauth/' + endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(INSTANCE_TIMEOUT_MS),
      headers: {
        'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json',
        ...(serviceAuth ? { authorization: 'Bearer ' + instance.exchangeSecret } : {}),
      },
      body: form
        ? new URLSearchParams(
            Object.entries(body).filter(([, v]) => typeof v === 'string') as [string, string][]
          ).toString()
        : JSON.stringify(body),
    });
    // Never proxy arbitrary headers, errors, redirects or response bodies from installations.
    const reader = response.body?.getReader();
    const chunks: Buffer[] = [];
    let length = 0;
    if (reader) {
      for (;;) {
        const next = await reader.read();
        if (next.done) break;
        length += next.value.length;
        if (length > 65536) {
          await reader.cancel();
          throw new Error();
        }
        chunks.push(Buffer.from(next.value));
      }
    }
    const bytes = Buffer.concat(chunks);
    const result = bytes.length ? JSON.parse(bytes.toString()) : {};
    if (response.ok && result && typeof result === 'object' && !Array.isArray(result)) {
      retryAfter.delete(instance.id);
      return result;
    }
    if (endpoint === 'token' && [400, 401].includes(response.status) && result?.error === 'invalid_client')
      throw new OAuthFailure('invalid_grant', 'The installation no longer recognizes this connection');
    if (
      [400, 401, 403].includes(response.status) &&
      [
        'invalid_request',
        'access_denied',
        'invalid_target',
        'invalid_scope',
        'invalid_token',
        'invalid_grant',
      ].includes(result?.error)
    )
      throw new OAuthFailure(result.error, 'The instance declined the request', response.status);
  } catch (error) {
    if (error instanceof OAuthFailure) throw error;
  } finally {
    const remaining = inFlight.get(instance.id) - 1;
    if (remaining) inFlight.set(instance.id, remaining);
    else inFlight.delete(instance.id);
  }
  // Only operator-provisioned identifiers, fixed route names and numeric status enter diagnostics.
  Logger.warn({ instance: instance.id, endpoint, status: response?.status || 0 }, 'McpOAuthHosted');
  retryAfter.set(instance.id, Date.now() + 1500);
  throw new OAuthFailure('temporarily_unavailable', 'Unable to contact the configured ToolJet instance', 503);
}

export function newHostedBinding(instance: HostedInstance, params: HostedParameters): HostedBinding {
  return {
    instance: instance.id,
    generation: derive(instance.exchangeSecret, 'installation', instance.url),
    resourceHash: pkceChallenge(params.resource),
    scope: params.scope,
    client: params.client_id,
    expires: Date.now() + CODE_BINDING_SECONDS * 1000,
    challenge: params.code_challenge,
    redirectHash: pkceChallenge(params.redirect_uri),
  };
}
