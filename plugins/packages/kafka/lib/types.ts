export type SaslMechanism = 'none' | 'plain' | 'scram-sha-256' | 'scram-sha-512';

export type SourceOptions = {
  brokers: string; // comma-separated host:port
  client_id?: string;
  sasl_mechanism: SaslMechanism;
  username?: string;
  password?: string;
  tls_enabled: boolean;
  tls_reject_unauthorized?: boolean;
  // Which stored certificates to use; unset (saved before the choice existed) uses whatever is stored.
  tls_certificate?: 'none' | 'ca_certificate' | 'client_certificate';
  ca_cert?: string;
  client_cert?: string;
  client_key?: string;
  allowed_topics?: string; // comma-separated exact names or prefix* patterns; empty = any
};

export type QueryOptions = {
  operation: 'subscribe' | 'produce';
  topic: string;
  // subscribe
  start_from?: 'latest' | 'last_n';
  last_n?: string | number;
  value_format?: 'json' | 'string';
  key_filter?: string;
  buffer_size?: string | number;
  // produce: values that are not text (an object from {{ }}) are sent as JSON
  key?: unknown;
  value?: unknown;
  headers?: Array<[string, unknown]>;
};
