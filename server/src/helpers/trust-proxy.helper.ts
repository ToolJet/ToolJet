export type TrustProxySetting = boolean | number | string[];

/**
 * Reads TOOLJET_TRUST_PROXY in Express's own forms: `true`/`false`, a hop count (`1`), or a comma-separated list of
 * IPs, CIDRs or Express names (`loopback, 10.0.0.0/8`).
 */
export function parseTrustProxy(value: string | undefined): TrustProxySetting | undefined {
  const text = value?.trim();
  if (!text) return undefined;
  if (/^(true|false)$/i.test(text)) return text.toLowerCase() === 'true';
  if (/^\d+$/.test(text)) return Number(text);
  return text
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/**
 * Sets Express `trust proxy` from TOOLJET_TRUST_PROXY; unset leaves Express untouched. Besides `req.ip` (rate limits,
 * audit IPs), it makes `req.hostname` follow X-Forwarded-Host and `req.protocol` follow X-Forwarded-Proto for every
 * reader, so the trusted proxy must overwrite those headers. Never `true` on an internet-facing deployment: the client
 * then picks `req.ip` through X-Forwarded-For; use a hop count or the proxies' CIDRs. Malformed list throws at boot
 * rather than trusting the wrong hop.
 */
export function applyTrustProxy(
  app: { set(setting: string, value: unknown): unknown },
  value: string | undefined = process.env.TOOLJET_TRUST_PROXY
): TrustProxySetting | undefined {
  const setting = parseTrustProxy(value);
  if (setting !== undefined) app.set('trust proxy', setting);
  return setting;
}
