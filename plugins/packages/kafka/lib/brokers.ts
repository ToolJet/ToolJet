import { validateUrlForSSRF } from '@tooljet-plugins/common';
import { KafkaAdapter } from './adapter';

// Same approach as the SMTP plugin: a raw TCP sink is checked through the URL validator, scheme irrelevant.
// Produce, test connection and subscribe call it for the bootstrap list before connecting AND for the brokers the
// cluster advertises in its metadata before using the connection, because a public bootstrap server can advertise
// internal addresses.
export async function assertBrokersAllowed(hosts: Array<{ host: string; port: number }>): Promise<void> {
  for (const { host, port } of hosts) {
    await validateUrlForSSRF(`https://${host}:${port}`);
  }
}

/**
 * Checks the brokers the cluster advertises, on a producer, before a consumer is created. A consumer always has a
 * group.id, so librdkafka looks up the group coordinator and connects to it (ApiVersion and SASL) on its own, before
 * any check could run. A producer has no group, and with librdkafka's sparse connections it only talks to the
 * bootstrap brokers (already checked) to fetch metadata. `onConnectError` maps a failed connect or metadata request.
 */
export async function assertAdvertisedBrokersAllowed(
  adapter: KafkaAdapter,
  config: Record<string, unknown>,
  onConnectError: (error: unknown) => never
): Promise<void> {
  const producer = await adapter.connectProducer(config).catch(onConnectError);
  try {
    await assertBrokersAllowed(await producer.getBrokerHosts().catch(onConnectError));
  } finally {
    await producer.disconnect().catch(() => undefined);
  }
}
