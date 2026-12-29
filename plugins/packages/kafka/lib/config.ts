import { QueryError } from '@tooljet-plugins/common';
import { SourceOptions } from './types';

// librdkafka also accepts `PROTO://host:port`, which the SSRF URL check would read as a different host, so only
// plain `host`, `host:port` or a bracketed IPv6 literal is accepted.
const BROKER_PATTERN = /^(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9._-]+)(?::(\d+))?$/;

function parseBroker(entry: string): { host: string; port: number } {
  const match = BROKER_PATTERN.exec(entry);
  const port = Number(match?.[2] ?? 9092);
  if (!match || port < 1 || port > 65535) {
    const message = `Invalid broker "${entry}": use host:port with a port from 1 to 65535`;
    throw new QueryError(message, message, {});
  }
  return { host: match[1], port };
}

export function parseBrokers(brokers: string): Array<{ host: string; port: number }> {
  const list = (brokers || '')
    .split(',')
    .map((b) => b.trim())
    .filter(Boolean)
    .map(parseBroker);
  if (list.length === 0) throw new QueryError('At least one broker is required', 'Brokers is empty', {});
  return list;
}

// client.id is sent to every broker and ends up in their logs and quotas; keep it to plain characters.
const CLIENT_ID_PATTERN = /^[A-Za-z0-9._-]{1,255}$/;

function clientId(raw: string | undefined): string {
  if (!raw) return 'tooljet';
  if (!CLIENT_ID_PATTERN.test(raw)) {
    const message = 'Invalid Client ID: use 1 to 255 letters, digits, ".", "_" or "-"';
    throw new QueryError(message, message, {});
  }
  return raw;
}

const SASL_NAMES = { plain: 'PLAIN', 'scram-sha-256': 'SCRAM-SHA-256', 'scram-sha-512': 'SCRAM-SHA-512' } as const;

export function buildClientConfig(sourceOptions: SourceOptions): Record<string, unknown> {
  const brokers = parseBrokers(sourceOptions.brokers);
  const sasl = sourceOptions.sasl_mechanism && sourceOptions.sasl_mechanism !== 'none';
  const tls = !!sourceOptions.tls_enabled;
  const config: Record<string, unknown> = {
    'bootstrap.servers': brokers.map((b) => `${b.host}:${b.port}`).join(','),
    'client.id': clientId(sourceOptions.client_id),
    'security.protocol': sasl ? (tls ? 'sasl_ssl' : 'sasl_plaintext') : tls ? 'ssl' : 'plaintext',
  };
  if (sasl) {
    config['sasl.mechanisms'] = SASL_NAMES[sourceOptions.sasl_mechanism];
    config['sasl.username'] = sourceOptions.username;
    config['sasl.password'] = sourceOptions.password;
  }
  if (tls) {
    config['enable.ssl.certificate.verification'] = sourceOptions.tls_reject_unauthorized !== false;
    // The form hides the certificates the chosen option doesn't use, but keeps their stored values: use only
    // the ones the choice asks for. Unset means the source was saved before the choice existed.
    const choice = sourceOptions.tls_certificate;
    const useCa = !choice || choice === 'ca_certificate' || choice === 'client_certificate';
    const useClient = !choice || choice === 'client_certificate';
    if (useCa && sourceOptions.ca_cert) config['ssl.ca.pem'] = sourceOptions.ca_cert;
    if (useClient && sourceOptions.client_cert) config['ssl.certificate.pem'] = sourceOptions.client_cert;
    if (useClient && sourceOptions.client_key) config['ssl.key.pem'] = sourceOptions.client_key;
  }
  return config;
}
