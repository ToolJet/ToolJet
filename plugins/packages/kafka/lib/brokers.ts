// plugins/packages/kafka/lib/brokers.ts
import { validateUrlForSSRF } from '@tooljet-plugins/common';

// Same approach as the SMTP plugin: a raw TCP sink is checked through the URL validator, scheme irrelevant.
// Called for the bootstrap list AND for the brokers the cluster advertises in its metadata, because a public
// bootstrap server can advertise internal addresses.
export async function assertBrokersAllowed(hosts: Array<{ host: string; port: number }>): Promise<void> {
  for (const { host, port } of hosts) {
    await validateUrlForSSRF(`https://${host}:${port}`);
  }
}
