/** What Express accepts for `trust proxy`: on/off, a hop count, or a list of trusted addresses, subnets or names. */
export type TrustProxySetting = boolean | number | string[];

/**
 * Reads TOOLJET_TRUST_PROXY in Express's own forms: `true`/`false`, a hop count (`1`), or a comma-separated list of
 * IPs, CIDRs or Express names (`loopback, 10.0.0.0/8`). Unset or blank means no setting at all.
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
 * Sets Express `trust proxy` when TOOLJET_TRUST_PROXY is set, so `req.ip` (rate limits, audit IPs) is the client behind
 * the proxies the operator trusts rather than the proxy itself. Unset leaves Express untouched. Express validates the
 * list when it is set, so a malformed address stops the boot instead of trusting the wrong hop.
 */
export function applyTrustProxy(
  app: { set(setting: string, value: unknown): unknown },
  value: string | undefined = process.env.TOOLJET_TRUST_PROXY
): TrustProxySetting | undefined {
  const setting = parseTrustProxy(value);
  if (setting !== undefined) app.set('trust proxy', setting);
  return setting;
}
