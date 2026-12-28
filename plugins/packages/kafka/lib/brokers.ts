// plugins/packages/kafka/lib/brokers.ts
import { validateUrlForSSRF } from '@tooljet-plugins/common';

// Same approach as the SMTP plugin: a raw TCP sink is checked through the URL validator, scheme irrelevant.
// Produce and test connection call it for the bootstrap list before connecting AND for the brokers the cluster
// advertises in its metadata before using the connection, because a public bootstrap server can advertise
// internal addresses.
export async function assertBrokersAllowed(hosts: Array<{ host: string; port: number }>): Promise<void> {
  for (const { host, port } of hosts) {
    await validateUrlForSSRF(`https://${host}:${port}`);
  }
}
