import fetch = require('node-fetch');

import { Auth } from '../library/auth';
import { validateOriginUrl } from '../library/target-validation';
import { ensureCompatible } from '../compatibility';
import {
  DELEGATION_REFUSED_HINT,
  type DirectIdentity,
  type DirectKind,
  credentialFetchOptions,
  directHeaders,
  directKindOf,
  jwtPayload,
} from '../direct-credential';

/*
  How `tooljet app` reaches a ToolJet instance. The target is, in order: --url and --token, then TOOLJET_URL and
  TOOLJET_PAT (or TOOLJET_TOKEN) from the environment, then the stored `tooljet login`. A URL without a token uses the
  stored login for that URL's instance. The personal access token is
  exchanged for a session (POST /api/personal-access-tokens/session), which every app, page and query route accepts,
  and whose JWT names the user (its email, and its user id, by which the dev track keys each user's bundle: see remote.ts).
*/

export interface Target {
  url: string;
  token: string;
  /**
   * 'session': `token` is already a ToolJet session (TOOLJET_SESSION_TOKEN, an in-product build), not a PAT.
   * 'delegation': `token` is an MCP OAuth delegation (TOOLJET_SESSION_TOKEN from an MCP server connected with OAuth).
   */
  kind?: 'pat' | DirectKind;
  workspaceId?: string;
}

/** The workspace and kind of a credential sent as it is (a session or a delegation); undefined for a PAT. */
export const directIdentity = (target: Target): DirectIdentity | undefined =>
  (target.kind === 'session' || target.kind === 'delegation') && target.workspaceId
    ? { workspaceId: target.workspaceId, kind: target.kind }
    : undefined;

export interface Session extends Target {
  organizationId: string;
  organizationSlug?: string;
  /** The signed-in user's email (the session token's subject); empty for an OAuth delegation, which carries no email. */
  email: string;
  /**
   * The signed-in user's id (the session token's `username`, a delegation's subject); empty when the token does not
   * carry it.
   */
  userId: string;
  /** fetch against the API with the user's credential (session cookie or delegation header) and workspace header. */
  api: (path: string, init?: { method?: string; body?: unknown }) => Promise<any>;
}

const sameOrigin = (a: string, b: string): boolean => {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
};

export const resolveTarget = (flags: { url?: string; token?: string } = {}): Target => {
  const url = flags.url ?? process.env.TOOLJET_URL;
  // An in-product build's MCP server runs as the signed-in user with a session, not a personal access token.
  // The session belongs to the instance TOOLJET_URL names, so it is never sent to another --url.
  const sessionToken = process.env.TOOLJET_SESSION_TOKEN;
  const sessionUrl = process.env.TOOLJET_URL;
  const sessionFits = !!sessionUrl && (!flags.url || sameOrigin(flags.url, sessionUrl));
  if (!flags.token && !process.env.TOOLJET_PAT && sessionToken && sessionFits && url) {
    const workspaceId = process.env.TOOLJET_WORKSPACE_ID;
    if (!workspaceId) throw new Error('TOOLJET_SESSION_TOKEN needs TOOLJET_WORKSPACE_ID beside it.');
    const urlError = validateOriginUrl(url);
    if (urlError !== true) throw new Error(urlError);
    return { url: url.replace(/\/+$/, ''), token: sessionToken, kind: directKindOf(sessionToken), workspaceId };
  }
  const token = flags.token ?? process.env.TOOLJET_PAT ?? process.env.TOOLJET_TOKEN;
  if (url || token) {
    if (!url) throw new Error('Give both a URL and a token (--url and --token, or TOOLJET_URL and TOOLJET_PAT).');
    const urlError = validateOriginUrl(url);
    if (urlError !== true) throw new Error(urlError);
    const origin = url.replace(/\/+$/, '');
    if (token) return { url: origin, token };
    // A URL alone (often TOOLJET_URL left in an agent's or CI's environment) names the instance: use its stored login.
    const stored = Auth.forOrigin(origin);
    if (stored) return { url: origin, token: stored.apiToken };
    const source = flags.url ? '--url' : 'TOOLJET_URL';
    throw new Error(
      `${source} is ${origin}, but no token was given and the CLI is not signed in there. ` +
        `Run: tooljet auth login --url ${origin}, ${flags.url ? 'or add --token' : 'set TOOLJET_PAT, or unset TOOLJET_URL'}.`
    );
  }
  const stored = Auth.resolve();
  return { url: stored.url.replace(/\/+$/, ''), token: stored.apiToken };
};

/** The server this command would talk to, for what does not need a session; undefined when not signed in anywhere. */
export const signedInServer = (flags: { url?: string; token?: string } = {}): string | undefined => {
  try {
    return resolveTarget(flags).url;
  } catch {
    return undefined;
  }
};

const jwtSubject = (jwt: string): string => {
  const payload = jwtPayload(jwt);
  return String(payload.sub ?? payload.userId ?? payload.id ?? '');
};
const jwtUserId = (jwt: string): string => String(jwtPayload(jwt).username ?? '');

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly body: string) {
    super(message);
  }
}

const sessionApi = (url: string, kind: DirectKind, token: string, workspaceId: string) => async (path: string, init: { method?: string; body?: unknown } = {}) => {
  const response = await fetch(`${url}/api${path}`, {
    method: init.method ?? 'GET',
    headers: {
      ...directHeaders(kind, token, workspaceId),
      ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    ...credentialFetchOptions(kind),
  });
  const text = await response.text();
  if (!response.ok) {
    let message = text;
    try {
      message = JSON.parse(text).message ?? text;
    } catch {
      /* not JSON */
    }
    const hint = kind === 'delegation' && response.status === 401 ? DELEGATION_REFUSED_HINT : '';
    throw new ApiError(`${init.method ?? 'GET'} ${path} failed (HTTP ${response.status}) on ${url}: ${String(message).slice(0, 300)}${hint}`, response.status, text);
  }
  return text ? JSON.parse(text) : null;
};

/** TOOLJET_URL beats the login, which is easy to forget when the server it names is the one that fails. */
const envOverrideNote = (url: string): string =>
  process.env.TOOLJET_URL?.replace(/\/+$/, '') === url
    ? ' TOOLJET_URL is set in your environment and overrides tooljet auth login; unset it to use your login.'
    : '';

export async function openSession(target: Target): Promise<Session> {
  await ensureCompatible(target.url);
  const direct = directIdentity(target);
  if (direct) {
    // Already a session or a delegation: no exchange. A session names the user by email (sub) and id (username);
    // a delegation carries only the id, as its subject.
    return {
      ...target,
      organizationId: direct.workspaceId,
      email: direct.kind === 'delegation' ? '' : jwtSubject(target.token),
      userId: direct.kind === 'delegation' ? jwtSubject(target.token) : jwtUserId(target.token),
      api: sessionApi(target.url, direct.kind, target.token, direct.workspaceId),
    };
  }
  const res = await fetch(`${target.url}/api/personal-access-tokens/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${target.token}` },
  }).catch((err: Error) => {
    throw new Error(`Could not reach ToolJet at ${target.url}: ${err.message}.${envOverrideNote(target.url)}`);
  });
  if (!res.ok) {
    const text = await res.text();
    throw new ApiError(
      res.status === 401
        ? `The ToolJet token was rejected by ${target.url}: it may have expired (a sign-in lasts 30 days), so run tooljet auth login again, or check it is a current personal access token for this instance.${envOverrideNote(target.url)}`
        : `Could not open a ToolJet session on ${target.url} (HTTP ${res.status}).${envOverrideNote(target.url)}`,
      res.status,
      text
    );
  }
  const body = (await res.json()) as { authToken: string; organizationId: string; organizationSlug?: string };
  const cookie = `tj_auth_token=${body.authToken}`;
  const api = async (path: string, init: { method?: string; body?: unknown } = {}) => {
    const response = await fetch(`${target.url}/api${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Cookie: cookie,
        'tj-workspace-id': body.organizationId,
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const text = await response.text();
    if (!response.ok) {
      let message = text;
      try {
        message = JSON.parse(text).message ?? text;
      } catch {
        /* not JSON */
      }
      throw new ApiError(`${init.method ?? 'GET'} ${path} failed (HTTP ${response.status}) on ${target.url}: ${String(message).slice(0, 300)}`, response.status, text);
    }
    return text ? JSON.parse(text) : null;
  };
  return {
    ...target,
    organizationId: body.organizationId,
    organizationSlug: body.organizationSlug ?? undefined,
    email: jwtSubject(body.authToken),
    userId: jwtUserId(body.authToken),
    api,
  };
}
