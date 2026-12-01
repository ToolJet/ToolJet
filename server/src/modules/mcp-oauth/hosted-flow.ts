import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import { OAuthStore, prunePendingOAuthClients, promoteOAuthClient } from './store';
import {
  ACCESS_SECONDS,
  REFRESH_SECONDS,
  INTERACTION_SECONDS,
  OAuthFailure,
  hash,
  secret,
  stringParam,
  equalSecret,
  validateRedirects,
  matchesRedirectUri,
  scopesParam,
} from './protocol';
import {
  HOSTED_PREFIX,
  HostedInstance,
  HostedKind,
  HostedParameters,
  hostedInstances,
  hostedClient,
  hostedPost,
  installationUrl,
  instanceResource,
  newHostedBinding,
  openHosted,
  pkceChallenge,
  sealHosted,
  upstreamVerifier,
} from './hosted';

type Client = { id: string; name: string; redirectUris: string[] };
type Settings = { issuer: string; browser: string; resource: string };
const HANDOFF_SECONDS = 90;
const unavailable = () =>
  new OAuthFailure('invalid_request', 'This connection expired or changed. Start again from your AI client.');
const rawCredential = (value: unknown, prefix: string) => {
  if (typeof value !== 'string' || !value.startsWith(prefix) || !/^[a-zA-Z0-9_-]{43}$/.test(value.slice(prefix.length)))
    throw new OAuthFailure('invalid_grant', 'Invalid installation credential');
  return value;
};

export class HostedOAuthFlow {
  constructor(
    private readonly config: ConfigService,
    private readonly db: DataSource,
    private readonly settings: Settings
  ) {}
  private get key(): string {
    return this.config.get<string>('SECRET_KEY_BASE');
  }
  private get instances() {
    return hostedInstances(this.config);
  }
  shortcut(resource: string) {
    const prefix = this.settings.resource + '/instances/';
    if (!resource.startsWith(prefix)) return undefined;
    const [id, workspace, ...extra] = resource.slice(prefix.length).split('/');
    const instance = this.instances.find((entry) => entry.id === id);
    if (!instance || extra.length || (workspace !== undefined && !/^[a-zA-Z0-9_-]{1,128}$/.test(workspace)))
      throw new OAuthFailure('invalid_target', 'Unknown team connection link');
    return instance;
  }
  available(resource: string) {
    return resource === this.settings.resource && this.instances.length > 0;
  }

  async chooser(params: HostedParameters, client: Client) {
    const id = secret(),
      csrf = secret();
    await new OAuthStore(this.db.manager).put(
      id,
      'interaction',
      client.id,
      null,
      { hostedChooser: params, browserHash: hash(csrf) },
      new Date(Date.now() + INTERACTION_SECONDS * 1000)
    );
    return { id, csrf, location: this.settings.issuer + '/hosted/choose?request=' + id };
  }
  async choice(id: string, csrf: string, consume = false) {
    const store = new OAuthStore(this.db.manager);
    const row = await store.artifact(id, 'interaction');
    if (
      !csrf ||
      !row?.payload.hostedChooser ||
      row.consumed_at ||
      row.expires_at <= new Date() ||
      !equalSecret(hash(csrf), row.payload.browserHash)
    )
      throw unavailable();
    const client: Client = await store.client(row.client_id);
    if (!client || (consume && !(await store.consume(row.id)))) throw unavailable();
    return { params: row.payload.hostedChooser as HostedParameters, client };
  }
  find(url: unknown) {
    const instance = this.instances.find((entry) => entry.url === installationUrl(url));
    if (!instance)
      throw new OAuthFailure(
        'invalid_request',
        'This instance is not connected. Check the URL or ask your administrator for the team link.'
      );
    return instance;
  }
  async handoff(params: HostedParameters, client: Client, instance: HostedInstance) {
    const upstreamResource =
      params.resource === this.settings.resource ? instanceResource(this.settings.resource, instance) : params.resource;
    const binding = newHostedBinding(instance, params);
    const capsule = sealHosted(this.config, 'code', binding);
    const response = await hostedPost(
      instance,
      'hosted/requests',
      {
        version: 1,
        issuer: this.settings.issuer,
        client_id: client.id,
        client_name: client.name,
        redirect_uris: client.redirectUris,
        params: {
          ...params,
          resource: upstreamResource,
          code_challenge: pkceChallenge(upstreamVerifier(this.key, capsule)),
        },
        capsule,
      },
      true
    );
    const ticket = rawCredential(response.ticket, '');
    return { id: '', csrf: '', location: instance.url + '/api/mcp-oauth/hosted/open?ticket=' + ticket };
  }

  async receive(body: Record<string, unknown>, authorization: string) {
    const key = this.config.get<string>('MCP_OAUTH_EXCHANGE_SECRET');
    const issuer = this.config.get<string>('MCP_OAUTH_HOSTED_ISSUER');
    if (
      this.config.get<string>('TOOLJET_EDITION')?.toLowerCase() !== 'ee' ||
      this.config.get('MCP_OAUTH_ENABLED') !== 'true' ||
      !key ||
      key.length < 32 ||
      !issuer ||
      body.issuer !== issuer ||
      !equalSecret(authorization || '', 'Bearer ' + key)
    )
      throw new OAuthFailure('invalid_client', 'Hosted connection unavailable', 401);
    if (body.version !== 1) throw new OAuthFailure('invalid_request', 'Incompatible hosted OAuth version');
    const original = stringParam(body.client_id, 'client_id');
    const client = hostedClient(key, original);
    const redirects = validateRedirects(body.redirect_uris);
    const name = stringParam(body.client_name, 'client_name');
    const capsule = stringParam(body.capsule, 'capsule');
    const input = body.params as Record<string, unknown>;
    if (!input || name.length > 120 || !capsule.startsWith(HOSTED_PREFIX.code)) throw unavailable();
    const params: HostedParameters = {};
    for (const field of ['redirect_uri', 'state', 'code_challenge', 'resource'])
      params[field] = stringParam(input[field], field);
    const teamBase = this.settings.resource;
    if (
      params.resource !== teamBase &&
      !(
        params.resource.startsWith(teamBase + '/') &&
        /^[a-zA-Z0-9_-]{1,128}$/.test(params.resource.slice(teamBase.length + 1))
      )
    )
      throw new OAuthFailure('invalid_target', 'Unknown installation resource');
    if (
      !redirects.some((uri) => matchesRedirectUri(params.redirect_uri, uri)) ||
      !/^[A-Za-z0-9_-]{43}$/.test(params.code_challenge)
    )
      throw unavailable();
    Object.assign(params, {
      response_type: 'code',
      code_challenge_method: 'S256',
      scope: scopesParam(input.scope).join(' '),
      client_id: client.id,
      hostedIssuer: issuer,
      hostedCapsule: capsule,
    });
    const ticket = secret();
    await this.db.transaction(async (manager) => {
      // Approved clients need no global DCR lock. Refresh the pending lifetime on a new attempt.
      const existing = await manager.query('SELECT first_authorized_at FROM mcp_oauth_clients WHERE id=$1', [
        client.id,
      ]);
      if (!existing.length) {
        await manager.query("SELECT pg_advisory_xact_lock(hashtext('mcp-oauth-registration'))");
        await prunePendingOAuthClients(manager);
        await manager.query(
          `INSERT INTO mcp_oauth_clients (id,name,redirect_uris,token_endpoint_auth_method,client_secret_hash)
           VALUES ($1,$2,$3,'client_secret_post',$4) ON CONFLICT (id) DO NOTHING`,
          [client.id, name, JSON.stringify(redirects), hash(client.secret)]
        );
      } else if (!existing[0].first_authorized_at) {
        await manager.query(
          'UPDATE mcp_oauth_clients SET created_at=now() WHERE id=$1 AND NOT disabled AND first_authorized_at IS NULL',
          [client.id]
        );
      }
      const store = new OAuthStore(manager);
      const stored = await store.client(client.id);
      if (!stored || !stored.redirectUris.some((uri) => matchesRedirectUri(params.redirect_uri, uri)))
        throw unavailable();
      await store.put(
        ticket,
        'interaction',
        client.id,
        null,
        { hostedRequest: params },
        new Date(Date.now() + HANDOFF_SECONDS * 1000)
      );
    });
    return { ticket };
  }
  async redeemTicket(ticket: string, manager: EntityManager) {
    const store = new OAuthStore(manager);
    const row = await store.artifact(ticket, 'interaction');
    if (
      !row?.payload.hostedRequest ||
      row.payload.hostedRequest.hostedIssuer !== this.config.get('MCP_OAUTH_HOSTED_ISSUER') ||
      row.expires_at <= new Date() ||
      !(await store.consume(row.id)) ||
      !(await store.client(row.client_id))
    )
      throw unavailable();
    return row.payload.hostedRequest as HostedParameters;
  }

  async token(kind: 'code' | 'refresh', raw: string, body: Record<string, unknown>, client: Client) {
    const [capsule, code, ...extra] = raw.split('.');
    if (extra.length || (kind === 'code') !== !!code) throw unavailable();
    const { binding, instance } = openHosted(this.config, kind, capsule);
    const resource = stringParam(body.resource, 'resource');
    if (binding.client !== client.id || binding.resourceHash !== pkceChallenge(resource))
      throw new OAuthFailure('invalid_grant', 'Credential does not match this client or resource');
    const upstream = hostedClient(instance.exchangeSecret, client.id);
    const form: Record<string, unknown> = {
      grant_type: body.grant_type,
      client_id: upstream.id,
      client_secret: upstream.secret,
      resource: resource === this.settings.resource ? instanceResource(resource, instance) : resource,
    };
    const allowed = scopesParam(binding.scope);
    const requested = body.scope === undefined ? allowed : scopesParam(body.scope);
    if (requested.some((permission) => !allowed.includes(permission)))
      throw new OAuthFailure('invalid_scope', 'Cannot increase the permissions of a connection');
    if (body.scope !== undefined) form.scope = requested.join(' ');
    if (kind === 'code') {
      const verifier = stringParam(body.code_verifier, 'code_verifier');
      if (
        !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
        !equalSecret(pkceChallenge(verifier), binding.challenge) ||
        !equalSecret(pkceChallenge(stringParam(body.redirect_uri, 'redirect_uri')), binding.redirectHash)
      )
        throw new OAuthFailure('invalid_grant', 'Invalid authorization code');
      Object.assign(form, {
        code: rawCredential(code, 'tj_oauth_code_'),
        redirect_uri: body.redirect_uri,
        code_verifier: upstreamVerifier(this.key, capsule),
      });
    } else {
      form.refresh_token = binding.credential;
    }
    const tokens = await hostedPost(instance, 'token', form);
    const refresh = rawCredential(tokens.refresh_token, 'tj_oauth_rt_');
    let access: string, ttl: number, scope: string[];
    try {
      access = rawCredential(tokens.access_token, 'tj_oauth_at_');
      ttl = Math.min(ACCESS_SECONDS, Number(tokens.expires_in));
      if (!Number.isInteger(ttl) || ttl < 1) throw unavailable();
      scope = scopesParam(tokens.scope ?? requested.join(' '));
      if (scope.some((permission) => !requested.includes(permission)))
        throw new OAuthFailure('invalid_scope', 'The installation returned unexpected permissions');
      if (kind === 'code') await this.db.transaction((manager) => promoteOAuthClient(manager, client.id));
    } catch (error) {
      // Approval follows upstream authentication so anonymous registrations cannot fill the approved quota.
      try {
        await hostedPost(instance, 'revoke', {
          client_id: upstream.id,
          client_secret: upstream.secret,
          token: refresh,
        });
      } catch {
        Logger.warn({ instance: instance.id, event: 'cleanup_unavailable' }, 'McpOAuthHosted');
      }
      throw error;
    }
    const pack = (kind: HostedKind, credential: string, seconds: number) =>
      sealHosted(this.config, kind, {
        instance: instance.id,
        generation: binding.generation,
        resourceHash: binding.resourceHash,
        scope: scope.join(' '),
        client: client.id,
        credential,
        expires: Date.now() + seconds * 1000,
      });
    return {
      token_type: 'Bearer',
      expires_in: ttl,
      scope: scope.join(' '),
      access_token: pack('access', access, ttl),
      refresh_token: pack('refresh', refresh, REFRESH_SECONDS),
    };
  }
  async revoke(kind: 'access' | 'refresh', raw: string, client: Client) {
    let opened: ReturnType<typeof openHosted>;
    try {
      opened = openHosted(this.config, kind, raw, true);
    } catch (error) {
      if (error instanceof OAuthFailure) return;
      throw error;
    }
    const { binding, instance } = opened;
    if (binding.client !== client.id) return;
    const upstream = hostedClient(instance.exchangeSecret, client.id);
    await hostedPost(instance, 'revoke', {
      client_id: upstream.id,
      client_secret: upstream.secret,
      token: binding.credential,
    });
  }
  async exchange(raw: string, resource: string) {
    const { instance, binding } = openHosted(this.config, 'access', raw);
    if (
      binding.resourceHash !== pkceChallenge(resource) ||
      !(await new OAuthStore(this.db.manager).client(binding.client))
    )
      throw new OAuthFailure('invalid_token', 'Connection unavailable', 401);
    const response = await hostedPost(
      instance,
      'exchange',
      {
        grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
        subject_token_type: 'urn:ietf:params:oauth:token-type:access_token',
        subject_token: binding.credential,
        resource: resource === this.settings.resource ? instanceResource(resource, instance) : resource,
      },
      true
    );
    const seconds = Math.min(ACCESS_SECONDS, Number(response.expires_in));
    if (!Number.isInteger(seconds) || seconds < 1)
      throw new OAuthFailure(
        'temporarily_unavailable',
        'The installation returned an invalid delegation lifetime',
        503
      );
    return {
      access_token: stringParam(response.access_token, 'access_token'),
      organization_id: stringParam(response.organization_id, 'organization_id'),
      organization_slug: typeof response.organization_slug === 'string' ? response.organization_slug : undefined,
      browser_url: instance.url,
      client_id: binding.client,
      user_id: stringParam(response.user_id, 'user_id'),
      issued_token_type: 'urn:ietf:params:oauth:token-type:access_token',
      token_type: 'Bearer',
      expires_in: seconds,
      scope: binding.scope,
      grant_id: stringParam(response.grant_id, 'grant_id'),
      hosted_instance_url: instance.url,
    };
  }
}
