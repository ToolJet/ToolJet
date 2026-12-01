import { lookup as dnsLookup } from 'dns';
import type { LookupFunction } from 'net';
import { Agent, fetch as undiciFetch, type RequestInit as UndiciRequestInit } from 'undici';
import { createSSRFSafeLookup, ResponseTooLargeError, validateUrlForSSRF } from '@tooljet-plugins/common';

export type McpFetch = (url: string | URL, init?: RequestInit) => Promise<Response>;

export class McpRedirectError extends Error {
  constructor(readonly host: string) {
    super(`The MCP server redirected to ${host}; redirects are not followed`);
    this.name = 'McpRedirectError';
  }
}

// createSSRFSafeLookup snapshots the SSRF config when it is created, so this wrapper builds a fresh one on every
// connection: the shared Agent below always applies the instance's current rules.
const lookup: LookupFunction = (hostname, options, callback) => {
  const safe = createSSRFSafeLookup() as LookupFunction | undefined;
  return (safe ?? dnsLookup)(hostname, options, callback);
};

const agent = new Agent({ connect: { lookup } });

const redirectHost = (location: string | null, requestUrl: string): string => {
  try {
    return new URL(location ?? requestUrl, requestUrl).host;
  } catch {
    return new URL(requestUrl).host;
  }
};

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

/**
 * fetch for the MCP SDK transports: every request passes the instance's SSRF rules (the URL check, then the same
 * rules at DNS lookup so rebinding is caught), redirects are refused so an allowed host can't bounce the request,
 * and response bytes across the whole session are capped at `maxResponseBytes`.
 */
export function createMcpFetch(options: { maxResponseBytes?: number } = {}): {
  fetch: McpFetch;
  exceeded: () => boolean;
} {
  const cap = options.maxResponseBytes > 0 ? options.maxResponseBytes : undefined;
  let received = 0;
  let exceeded = false;

  const fetch: McpFetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.href;
    await validateUrlForSSRF(url);
    const response = (await undiciFetch(url, {
      ...(init as UndiciRequestInit),
      redirect: 'manual',
      dispatcher: agent,
    })) as unknown as Response;

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel();
      throw new McpRedirectError(redirectHost(location, url));
    }
    if (!cap || !response.body || NULL_BODY_STATUSES.has(response.status)) return response;

    const counted = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          received += chunk.byteLength;
          if (received > cap) {
            exceeded = true;
            controller.error(new ResponseTooLargeError(cap));
            return;
          }
          controller.enqueue(chunk);
        },
      })
    );
    return new Response(counted, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  };

  return { fetch, exceeded: () => exceeded };
}
