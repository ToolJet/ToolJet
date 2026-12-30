import { AsyncLocalStorage } from 'async_hooks';
import * as dns from 'dns';
import * as http from 'http';
import * as net from 'net';
import { runInThisContext } from 'vm';
import { Logger } from '@nestjs/common';
import { Agent } from 'undici';
import { connectionBlockReason } from '@helpers/ssrf-protection.helper';
import { isUncheckedDatabaseSource, OutboundSource } from './outbound-hosts';

/**
 * Checks the real address of every connection that data source plugin code opens.
 *
 * Two parts:
 * 1. `guardPlugin` wraps each plugin method, so all the async work a plugin starts is marked as plugin code.
 * 2. `net.Socket.prototype.connect`, which every Node socket goes through (http, https, http2, TLS, fetch, database
 *    drivers written in JavaScript), checks the address when the mark is present. ToolJet's own connections carry
 *    no mark and are not touched.
 *
 * The address checked is the one the socket connects to, after DNS, so the option a plugin keeps its host in does
 * not matter. A connection is checked when it opens, not each time it is used, so plugin code also gets connection
 * pools of its own (`poolKey`): it can never be handed an idle connection that the server, or a plugin with other
 * rights, opened. A driver with native code opens its connections outside Node and is not seen here: the host check in
 * `outbound-hosts.ts` covers it.
 */

type PluginCall = OutboundSource & { awsCredentials: boolean };

// The socket patch is put on once per process, so its state lives on a process-wide key: a second copy of this
// module (a test runner loads one per spec file) must mark plugin code in the store that the patch reads.
type GuardState = { pluginCall: AsyncLocalStorage<PluginCall>; listenPorts: Set<number>; installed: boolean };
const STATE_KEY = Symbol.for('tooljet.outboundGuard');
const globals = globalThis as { [STATE_KEY]?: GuardState };
const state = (globals[STATE_KEY] ??= {
  pluginCall: new AsyncLocalStorage<PluginCall>(),
  listenPorts: new Set<number>(), // local ports that plugin code is listening on: the local end of an SSH tunnel
  installed: false,
});
const { pluginCall, listenPorts: pluginListenPorts } = state;

// The AWS SDK reads the role of the server from these addresses: EC2 instance metadata, ECS task credentials and
// EKS Pod Identity, each over IPv4 and IPv6.
const AWS_CREDENTIAL_ADDRESSES = new Set([
  '169.254.169.254',
  'fd00:ec2::254',
  '169.254.170.2',
  '169.254.170.23',
  'fd00:ec2::23',
]);
// Built-in kinds with a credentials setting, where every value but access keys means the role of the server.
const AWS_ROLE_KINDS = new Set(['s3', 'dynamodb', 'amazonses']);

/**
 * True when a data source is set to sign requests with the role of the server. Built-in plugins only: a marketplace
 * `pluginId` picks the plugin whatever `kind` says.
 */
function usesServerAwsRole(source: OutboundSource, options: Record<string, unknown>): boolean {
  if (source.pluginId) return false;
  if (source.kind === 'restapi') return !!options.use_credential_provider_chain;
  const credentials = options.instance_metadata_credentials;
  return AWS_ROLE_KINDS.has(source.kind) && typeof credentials === 'string' && credentials !== 'iam_access_keys';
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

// Calls with the same key are checked by the same rules, so they may share idle connections.
const poolKey = (call: PluginCall) => `plugin:${call.pluginId || call.kind}${call.awsCredentials ? ':role' : ''}`;

type Dispatcher = { dispatch(options: unknown, handler: unknown): boolean };
// Not a public interface of Node: the key its HTTP client keeps the `fetch` dispatcher on.
const FETCH_DISPATCHER = Symbol.for('undici.globalDispatcher.1');
type FetchGlobals = { [FETCH_DISPATCHER]?: Dispatcher };

/**
 * Gives plugin code its own pools in `fetch`. Node keeps the dispatcher that `fetch` uses on a global key; this puts
 * one in its place that sends a plugin call to a dispatcher kept for its pool key, and everything else to the
 * original. A client library that bundles its own undici reads the same key, so it is covered too.
 *
 * Exported for its spec; the guard calls it once, when it is installed.
 */
export function separateFetchPools(
  // Node keeps the key on the global object of its own realm. That is `globalThis` here, except under a test
  // runner, which gives each spec file a global object of its own.
  fetchGlobals: FetchGlobals = runInThisContext('globalThis')
): void {
  // Node sets the dispatcher on the first fetch call. This call opens no connection.
  if (!fetchGlobals[FETCH_DISPATCHER]) void fetch('data:,').catch(() => undefined);
  const serverDispatcher = fetchGlobals[FETCH_DISPATCHER];
  if (!serverDispatcher) {
    // A later Node may keep the dispatcher somewhere else. Say so: without this, plugin code and the server
    // share idle `fetch` connections again and nothing shows it.
    new Logger('OutboundGuard').warn(
      'Could not find the fetch dispatcher of this Node version. Plugin code shares idle fetch connections with ' +
        'the server, so a reused connection is not checked. Update separateFetchPools in ssrf/outbound-guard.ts.'
    );
    return;
  }

  // Always a plain Agent, never a copy of the server's dispatcher: that one may be a class that needs arguments
  // (a proxy client needs its URL), or carry settings meant for the server's own requests.
  const pluginDispatchers = new Map<string, Dispatcher>();
  const dispatcherFor = (call: PluginCall | undefined): Dispatcher => {
    if (!call) return serverDispatcher;
    const key = poolKey(call);
    if (!pluginDispatchers.has(key)) pluginDispatchers.set(key, new Agent() as unknown as Dispatcher);
    return pluginDispatchers.get(key);
  };

  fetchGlobals[FETCH_DISPATCHER] = new Proxy(serverDispatcher, {
    get(target, property) {
      if (property === 'dispatch') {
        return (options: unknown, handler: unknown) => dispatcherFor(pluginCall.getStore()).dispatch(options, handler);
      }
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/** Wraps a plugin so that every connection its methods open is checked. */
export function guardPlugin<T extends object>(service: T, source: OutboundSource): T {
  return new Proxy(service, {
    get(target, property) {
      const value = Reflect.get(target, property, target);
      if (typeof value !== 'function' || property === 'constructor') return value;
      return (...args: unknown[]) => {
        // The source options are the first argument of most methods and the third of `invokeMethod`.
        const awsCredentials = args.some(
          (arg) => !!arg && typeof arg === 'object' && usesServerAwsRole(source, arg as Record<string, unknown>)
        );
        return pluginCall.run({ ...source, awsCredentials }, () => value.apply(target, args));
      };
    },
  });
}

// The proxy that TOOLJET_HTTP_PROXY sets for the whole server. Requests through it connect to the proxy itself.
function isServerProxy(host: string, port: number): boolean {
  const proxy = process.env.GLOBAL_AGENT_HTTP_PROXY || process.env.TOOLJET_HTTP_PROXY;
  if (!proxy) return false;
  try {
    const url = new URL(proxy);
    return url.hostname === host && Number(url.port || (url.protocol === 'https:' ? 443 : 80)) === port;
  } catch {
    return false;
  }
}

function blockReason(call: PluginCall, ip: string, hostname?: string): string | null {
  if (call.awsCredentials && AWS_CREDENTIAL_ADDRESSES.has(ip)) return null;
  return connectionBlockReason(ip, hostname);
}

function blockedError(message: string): NodeJS.ErrnoException {
  const error: NodeJS.ErrnoException = new Error(message);
  error.code = 'SSRF_BLOCKED';
  return error;
}

type LookupFunction = NonNullable<net.TcpSocketConnectOpts['lookup']>;

// A lookup that refuses a name when any address it resolves to is blocked. It wraps the caller's own lookup.
function checkedLookup(call: PluginCall, lookup: LookupFunction): LookupFunction {
  return ((hostname: string, options: unknown, callback?: (...results: unknown[]) => void) => {
    const done = (typeof options === 'function' ? options : callback) as (...results: unknown[]) => void;
    const lookupOptions = typeof options === 'function' ? {} : options;
    (lookup as (...lookupArgs: unknown[]) => void)(
      hostname,
      lookupOptions,
      (error: Error | null, address: string | dns.LookupAddress[], family?: number) => {
        if (error) return done(error);
        const addresses = Array.isArray(address) ? address.map((entry) => entry.address) : [address];
        for (const ip of addresses) {
          const reason = blockReason(call, ip, hostname);
          if (reason) return setImmediate(done, blockedError(reason)); // never sooner: see checkedConnectArgs
        }
        return done(null, address, family);
      }
    );
  }) as LookupFunction;
}

// `connect` takes (options, cb), (port, host, cb), (path, cb), or the array Node builds from those.
function connectOptions(args: unknown[]): net.TcpSocketConnectOpts | null {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (first !== null && typeof first === 'object') {
    const options = first as net.TcpSocketConnectOpts & { path?: string };
    return options.path ? null : options;
  }
  const port = Number(first);
  if (typeof first === 'string' && !(port >= 0)) return null; // a pipe name
  return { port, host: typeof args[1] === 'string' ? args[1] : undefined };
}

/**
 * The arguments to connect with. A name is checked when it resolves, by the lookup put on the options.
 *
 * A blocked address also fails in the lookup: the socket is given a name that cannot resolve and a lookup that
 * answers with the error. A failed lookup is an error every client is ready for. An error emitted sooner, by
 * destroying the socket here or on the next tick, comes before some clients listen for it (got, on a redirect),
 * and an error nobody listens for ends the process.
 */
function checkedConnectArgs(call: PluginCall, args: unknown[]): unknown[] {
  const options = connectOptions(args);
  if (!options || isUncheckedDatabaseSource(call)) return args;

  const host = (options.host || 'localhost').replace(/^\[|\]$/g, '');
  const port = Number(options.port);
  if (isServerProxy(host, port)) return args;
  if (LOOPBACK_HOSTS.has(host.toLowerCase()) && pluginListenPorts.has(port)) return args;

  let checked: net.TcpSocketConnectOpts;
  if (net.isIP(host)) {
    const reason = blockReason(call, host);
    if (!reason) return args;
    // Answered on a later turn of the event loop, as a real lookup is. Never sooner: see the comment above.
    const refuse = ((_hostname: string, _options: unknown, callback: (error: Error) => void) =>
      setImmediate(callback, blockedError(reason))) as unknown as LookupFunction;
    checked = { ...options, host: 'blocked-address.invalid', lookup: refuse };
  } else {
    checked = { ...options, lookup: checkedLookup(call, options.lookup || (dns.lookup as LookupFunction)) };
  }
  if (Array.isArray(args[0])) {
    args[0][0] = checked; // Node's own array form: keep the array, it carries a marker
    return args;
  }
  if (typeof args[0] === 'object') return [checked, ...args.slice(1)];
  return [checked, ...args.slice(typeof args[1] === 'string' ? 2 : 1)];
}

/** Puts the check on Node's sockets. Safe to call more than once. `SSRF_OUTBOUND_GUARD=off` leaves it out. */
export function installOutboundGuard(): void {
  if (state.installed || process.env.SSRF_OUTBOUND_GUARD === 'off') return;
  state.installed = true;

  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    const call = pluginCall.getStore();
    if (!call) return connect.apply(this, args);
    return connect.apply(this, checkedConnectArgs(call, args));
  } as typeof net.Socket.prototype.connect;

  // http and https agents pool idle sockets by this name. https builds its name from this one.
  const getName = http.Agent.prototype.getName;
  http.Agent.prototype.getName = function (this: http.Agent, ...args: Parameters<typeof getName>) {
    const name = getName.apply(this, args);
    const call = pluginCall.getStore();
    return call ? `${name}:${poolKey(call)}` : name;
  };
  separateFetchPools();

  const listen = net.Server.prototype.listen;
  net.Server.prototype.listen = function (this: net.Server, ...args: unknown[]) {
    if (pluginCall.getStore()) {
      this.once('listening', () => {
        const address = this.address();
        if (address === null || typeof address === 'string') return;
        pluginListenPorts.add(address.port);
        this.once('close', () => pluginListenPorts.delete(address.port));
      });
    }
    return listen.apply(this, args);
  } as typeof net.Server.prototype.listen;
}

installOutboundGuard();
