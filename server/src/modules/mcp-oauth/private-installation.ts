import { createHmac, createHash } from 'crypto';

// All replicas read the same enrollment row. Re-enabling creates a new row and resource.
// Derive purpose-specific credentials so neither the installation signing key nor an
// API-exchange credential ever has to be presented to the public relay.
export const PRIVATE_MCP_SETTING = 'HOSTED_MCP_ENROLLMENT';
export function privateInstallation(enrollmentId: string, env: NodeJS.ProcessEnv) {
  if (!env.SECRET_KEY_BASE || env.SECRET_KEY_BASE.length < 32) throw new Error('Installation signing key unavailable');
  const subpath = (env.SUB_PATH || '').replace(/^\/+|\/+$/g, '');
  const browser = new URL(env.TOOLJET_HOST).origin + (subpath ? '/' + subpath : '');
  const issuer = new URL(env.MCP_OAUTH_ISSUER || browser + '/api/mcp-oauth').href;
  const base = new URL(env.MCP_OAUTH_HOSTED_RESOURCE_URL || 'https://mcp-oauth.tooljet.com/mcp');
  for (const url of [base, new URL(issuer), new URL(browser)]) {
    if (
      url.search ||
      url.hash ||
      url.username ||
      url.password ||
      (url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
    ) {
      throw new Error('Invalid hosted MCP address');
    }
  }
  const issuerUrl = new URL(issuer);
  if (
    issuerUrl.hostname !== new URL(browser).hostname ||
    issuerUrl.protocol !== new URL(browser).protocol ||
    issuerUrl.pathname !== (subpath ? '/' + subpath : '') + '/api/mcp-oauth'
  )
    throw new Error('Invalid private OAuth issuer');
  const derive = (use: string) =>
    createHmac('sha256', env.SECRET_KEY_BASE)
      .update(['private-mcp-v1', enrollmentId, issuer, base.href, use].join('\0'))
      .digest('base64url');
  const credential = derive('connector');
  const id = createHash('sha256')
    .update('tooljet-mcp-relay-v1\0' + issuer + '\0' + credential)
    .digest('hex');
  const resource = base.href.replace(/\/$/, '') + '/instances/' + id;
  return { enrollmentId, issuer, resource, browser, credential, exchangeSecret: derive('local-exchange') };
}

export type PrivateInstallation = ReturnType<typeof privateInstallation>;
let active: PrivateInstallation | undefined;
export const setPrivateInstallation = (value?: PrivateInstallation) => {
  active = value;
};
export function currentPrivateInstallation(edition: unknown, flag: unknown) {
  return typeof edition === 'string' && edition.toLowerCase() === 'ee' && flag !== 'false' ? active : undefined;
}
