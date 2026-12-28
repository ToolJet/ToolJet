// plugins/packages/kafka/lib/messages.ts
import { StreamMessage } from '@tooljet-plugins/common';
import { RawKafkaMessage } from './adapter';

const asString = (v: Buffer | string | null | undefined): string | null =>
  v === null || v === undefined ? null : Buffer.isBuffer(v) ? v.toString('utf8') : String(v);

export function toStreamMessage(raw: RawKafkaMessage, valueFormat: 'json' | 'string' = 'json'): StreamMessage {
  const text = asString(raw.value);
  let value: unknown = text;
  if (valueFormat === 'json' && text !== null) {
    try {
      value = JSON.parse(text);
    } catch {
      value = text;
    }
  }
  const headers: Record<string, string> = {};
  for (const h of raw.headers || []) {
    for (const [k, v] of Object.entries(h)) headers[k] = asString(v) ?? '';
  }
  return {
    topic: raw.topic,
    partition: raw.partition,
    offset: raw.offset,
    timestamp: raw.timestamp,
    key: asString(raw.key),
    value,
    headers,
  };
}

export function matchesKeyFilter(raw: RawKafkaMessage, keyFilter?: string): boolean {
  if (!keyFilter) return true;
  return asString(raw.key) === keyFilter;
}
