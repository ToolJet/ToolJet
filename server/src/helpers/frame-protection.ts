import type { Request } from 'express';
import { ServerResponse } from 'http';
import { join, sep } from 'path';

const releasedAppPath = /^\/applications\/([^/]+)(?:\/([^/]+))?\/?$/;
const embedAppPath = /^\/embed-apps\/[\w-]+\/?$/;
const appAuthPages = new Set(['login', 'signup', 'forgot-password', 'reset-password']);
const httpOrigin = /^https?:\/\/(?:[a-z\d.-]+|\[[\da-f:]+\])(?::\d+)?$/i;
const singlePathSegment = /^[^/\\%]+$/;

export function parseAppEmbedOrigins(setting: string): Map<string, string[]> {
  const originsByApp = new Map<string, string[]>();
  if (!setting) return originsByApp;

  let config: unknown;
  try {
    config = JSON.parse(setting);
  } catch {
    return originsByApp;
  }

  if (!config || typeof config !== 'object' || Array.isArray(config)) return originsByApp;
  for (const [slug, values] of Object.entries(config)) {
    if (!singlePathSegment.test(slug) || !Array.isArray(values)) continue;
    const origins = values.flatMap((value: unknown) => {
      if (typeof value !== 'string' || !httpOrigin.test(value)) return [];
      const url = URL.parse(value);
      return url ? [url.origin] : [];
    });
    if (origins.length) originsByApp.set(slug, [...new Set(origins)]);
  }
  return originsByApp;
}

export function getEmbeddedAppSlug(path: string, query: Request['query']): string | undefined {
  if (embedAppPath.test(path) && typeof query.appSlug === 'string') return query.appSlug;

  const viewer = releasedAppPath.exec(path);
  if (!viewer || 'version' in query || 'env' in query) return;
  try {
    const slug = decodeURIComponent(viewer[1]);
    const page = viewer[2] && decodeURIComponent(viewer[2]);
    if (!singlePathSegment.test(slug)) return;
    if (page && (!singlePathSegment.test(page) || appAuthPages.has(page.toLowerCase()))) return;
    return slug;
  } catch {
    // A malformed path never gets an embedding exception.
    return;
  }
}

export function setFrameAncestors(response: ServerResponse, ancestors: string[]) {
  const policy = String(response.getHeader('Content-Security-Policy') ?? '');
  const directives = policy.split(';').filter((directive) => directive && !/^\s*frame-ancestors\b/i.test(directive));
  directives.push(`frame-ancestors ${ancestors.join(' ')}`);
  response.setHeader('Content-Security-Policy', directives.join(';'));
}

export function setComponentAssetFrameHeaders(
  response: ServerResponse,
  filePath: string,
  componentAssets: string,
  trustedOrigins: string[]
) {
  const isShell = filePath === join(componentAssets, 'shell.html');
  const isTemplate = filePath.startsWith(`${join(componentAssets, 'templates')}${sep}`) && filePath.endsWith('.html');
  if (!isShell && !isTemplate) return;

  // A shell nested inside an embedded ToolJet app also has the customer portal as an ancestor.
  setFrameAncestors(response, ["'self'", ...(isShell ? trustedOrigins : [])]);
  response.setHeader('X-Frame-Options', 'SAMEORIGIN');
  if (isShell) {
    const policy = response.getHeader('Content-Security-Policy');
    response.setHeader('Content-Security-Policy', `${policy};sandbox allow-scripts`);
  }
}
