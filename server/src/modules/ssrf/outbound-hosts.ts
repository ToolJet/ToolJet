import * as dns from 'dns/promises';
import * as net from 'net';
import { BadRequestException } from '@nestjs/common';
import {
  connectionBlockReason,
  isSSRFProtectionEnabled,
  SSRF_RUNTIME_CONFIG_KEY,
} from '@helpers/ssrf-protection.helper';

export type OutboundSource = { kind: string; pluginId?: string | null };

// Source options that hold a URL the plugin will call.
const URL_OPTION_KEYS = [
  'url',
  'base_url',
  'view_url',
  'access_token_url',
  'endpoint',
  'node',
  'workspaceHost',
  'server_url',
  'site_url',
  'data_api_url',
  'baseUrl',
  'gatewayUrl',
  'instance_url',
  'project_url',
  'instanceUrl',
];

// Built-in database drivers. Under the EE runtime config their addresses are not checked: a self-hosted
// database on the private network is the normal case there. CE and Cloud check them like any other kind.
const DATABASE_KINDS = new Set([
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

// Built-in kinds that can reach the database through an SSH tunnel.
const SSH_TUNNEL_KINDS = new Set(['postgresql', 'fujitsupostgres', 'mysql', 'mariadb', 'mssql', 'mongodb']);

// A marketplace `pluginId` picks the plugin whatever `kind` says, so it never counts as a built-in kind.
const isBuiltIn = (source: OutboundSource, kinds: Set<string>) => !source.pluginId && kinds.has(source.kind);

export function isUncheckedDatabaseSource(source: OutboundSource): boolean {
  return !!(globalThis as Record<string, unknown>)[SSRF_RUNTIME_CONFIG_KEY] && isBuiltIn(source, DATABASE_KINDS);
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

// Hosts of a URL-style connection string, which may list several. A +srv name is left out: it resolves through SRV
// records to other names, and the connection guard checks the addresses those lead to.
function connectionStringHosts(connectionString: string): string[] {
  const url = connectionString.match(/^([a-z][a-z0-9+.-]*):\/\/([^/?#;]*)/i);
  if (!url || /\+srv$/i.test(url[1])) return [];
  return url[2]
    .slice(url[2].lastIndexOf('@') + 1)
    .split(',')
    .filter(Boolean);
}

/**
 * The hosts and URLs that the saved options say a data source will reach. The caller checks them.
 *
 * This is the early check: it gives a clear error before the query runs, and it is the only check for a driver with
 * native code, which opens its connections outside Node. The connection guard (`outbound-guard.ts`) is the
 * protection for everything else, so a missed option here is not a way through.
 *
 * `queryHost` replaces the saved host only when the data source allows dynamic connection parameters.
 */
export function hostsToCheck(source: OutboundSource, options: Record<string, unknown>, queryHost?: unknown): string[] {
  const hosts = new Set<string>();
  const add = (value: unknown) => {
    if (text(value)) hosts.add(text(value));
  };

  for (const key of URL_OPTION_KEYS) {
    // S3 keeps a custom endpoint it is not using when the endpoint switch is off.
    if (key === 'endpoint' && isBuiltIn(source, new Set(['s3'])) && options?.endpoint_enabled === false) continue;
    add(options?.[key]);
  }

  if (isUncheckedDatabaseSource(source)) return [...hosts];

  // Through a tunnel the SSH server opens the database connection, so only the SSH server is reached from here.
  if (isBuiltIn(source, SSH_TUNNEL_KINDS) && options?.ssh_enabled === 'enabled') {
    add(options?.ssh_host);
    return [...hosts];
  }

  // `host` is checked in every connection mode: some drivers read it in connection string mode too. With the
  // +srv format it is a name for SRV records, not an address.
  if (!/\+srv$/i.test(text(options?.connection_format))) add(options?.host);
  if (options?.allow_dynamic_connection_parameters) add(queryHost);

  // A string left behind in manual mode is not used.
  const connectionType = text(options?.connection_type);
  if (!connectionType || connectionType.includes('string')) {
    connectionStringHosts(text(options?.connection_string)).forEach(add);
  }
  return [...hosts];
}

// The host names in one value from `hostsToCheck`: a URL, or a host with an optional port, or several of those
// separated by commas. What cannot be read as a host (a socket path, say) is left out.
function hostNames(value: string): string[] {
  // A gRPC address is a host with a grpc scheme or none.
  const address = value.replace(/^grpcs?:\/\//i, '');
  const parts = /^[a-z][a-z0-9+.-]*:\/\//i.test(address) ? [address] : address.split(',').map((part) => part.trim());
  return parts.flatMap((part) => {
    if (net.isIP(part)) return [part];
    try {
      const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(part) ? part : `tcp://${part}`);
      return url.hostname ? [url.hostname.replace(/^\[|\]$/g, '').toLowerCase()] : [];
    } catch {
      return [];
    }
  });
}

/**
 * Refuses one value from `hostsToCheck` when it is known to be not allowed: a URL with a scheme that is not for the
 * web, a Unix socket URL, a blocked address, or a name that resolves to one.
 *
 * It does not refuse what it cannot read or resolve. The connection guard decides those when the plugin connects,
 * so a host this server cannot resolve itself (one behind the proxy, a list of hosts, a socket path) keeps working.
 */
export async function assertHostAllowed(value: string): Promise<void> {
  if (!isSSRFProtectionEnabled()) return;

  const scheme = value.match(/^([a-z][a-z0-9+.-]*):\/\//i)?.[1].toLowerCase();
  if (scheme && !['http', 'https', 'grpc', 'grpcs'].includes(scheme)) {
    throw new BadRequestException(`URL scheme '${scheme}:' is not allowed`);
  }

  for (const host of hostNames(value)) {
    // got reads http://unix:/path as a Unix socket, which the guard does not check.
    if (scheme && host === 'unix') throw new BadRequestException('Unix socket URLs are not allowed');

    let addresses = [host];
    if (!net.isIP(host)) {
      const answers = await dns.lookup(host, { all: true }).catch(() => []);
      addresses = answers.map((answer) => answer.address);
    }
    for (const address of addresses) {
      const reason = connectionBlockReason(address, host);
      if (reason) throw new BadRequestException(reason);
    }
  }
}
