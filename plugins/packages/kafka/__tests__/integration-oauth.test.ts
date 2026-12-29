// Opt-in, against a real broker that accepts only SASL/OAUTHBEARER and re-authenticates every connection every 10 s,
// so a stream only survives if the client keeps fetching tokens. The broker uses Kafka's unsecured JWT validator; the
// token endpoint is a server this test starts.
//   docker run -d --name kafka-oauth-it -p 9094:9094 \
//     -e KAFKA_NODE_ID=1 -e KAFKA_PROCESS_ROLES=broker,controller -e CLUSTER_ID=oauth-it-cluster-0001 \
//     -e KAFKA_LISTENERS=SASL://:9094,INTERNAL://:29092,CONTROLLER://:9093 \
//     -e KAFKA_ADVERTISED_LISTENERS=SASL://localhost:9094,INTERNAL://localhost:29092 \
//     -e KAFKA_LISTENER_SECURITY_PROTOCOL_MAP=SASL:SASL_PLAINTEXT,INTERNAL:PLAINTEXT,CONTROLLER:PLAINTEXT \
//     -e KAFKA_INTER_BROKER_LISTENER_NAME=INTERNAL -e KAFKA_CONTROLLER_LISTENER_NAMES=CONTROLLER \
//     -e KAFKA_CONTROLLER_QUORUM_VOTERS=1@localhost:9093 -e KAFKA_OFFSETS_TOPIC_REPLICATION_FACTOR=1 \
//     -e KAFKA_LISTENER_NAME_SASL_SASL_ENABLED_MECHANISMS=OAUTHBEARER \
//     -e KAFKA_LISTENER_NAME_SASL_OAUTHBEARER_CONNECTIONS_MAX_REAUTH_MS=10000 \
//     -e 'KAFKA_LISTENER_NAME_SASL_OAUTHBEARER_SASL_JAAS_CONFIG=org.apache.kafka.common.security.oauthbearer.OAuthBearerLoginModule required;' \
//     apache/kafka:3.9.0
//   KAFKA_OAUTH_TEST_BROKERS=localhost:9094 SSRF_PROTECTION_ENABLED=false \
//     npx jest packages/kafka/__tests__/integration-oauth.test.ts
import http from 'http';
import { AddressInfo } from 'net';
import KafkaQueryService from '../lib';
import { SourceOptions } from '../lib/types';

const brokers = process.env.KAFKA_OAUTH_TEST_BROKERS;
const maybe = brokers ? describe : describe.skip;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

const TOKEN_LIFETIME_S = 15;

maybe('Kafka plugin with OAUTHBEARER against a real broker', () => {
  let server: http.Server;
  let tokenUrl: string;
  const requests: Array<{ authorization?: string; body: string }> = [];
  let refuse = false;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        requests.push({ authorization: req.headers.authorization, body });
        if (refuse) {
          res.writeHead(401, { 'content-type': 'application/json' }).end('{"error":"invalid_client"}');
          return;
        }
        const now = Math.floor(Date.now() / 1000);
        const token = `${b64({ alg: 'none' })}.${b64({ sub: 'orders-app', iat: now, exp: now + TOKEN_LIFETIME_S })}.`;
        res
          .writeHead(200, { 'content-type': 'application/json' })
          .end(JSON.stringify({ access_token: token, token_type: 'Bearer', expires_in: TOKEN_LIFETIME_S }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    tokenUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/token`;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  beforeEach(() => {
    requests.length = 0;
    refuse = false;
  });

  const source = (): SourceOptions => ({
    brokers,
    sasl_mechanism: 'oauthbearer',
    tls_enabled: false,
    access_token_url: tokenUrl,
    client_id: 'svc-orders',
    client_secret: 'shh',
    client_auth: 'header',
    scopes: 'kafka',
  });

  it('tests the connection and produces with a fetched token, sending the client credentials as configured', async () => {
    const service = new KafkaQueryService();
    await expect(service.testConnection(source())).resolves.toEqual({ status: 'ok' });
    await service.run(source(), { operation: 'produce', topic: `tj-oauth-${Date.now()}`, value: 'x' });
    expect(requests.length).toBeGreaterThanOrEqual(2);
    expect(requests[0].authorization).toBe(`Basic ${Buffer.from('svc-orders:shh').toString('base64')}`);
    expect(requests[0].body).toContain('grant_type=client_credentials');
    expect(requests[0].body).toContain('scope=kafka');
  }, 30_000);

  it('fails at once with a non-retryable authorization error when the token endpoint refuses', async () => {
    refuse = true;
    await expect(new KafkaQueryService().testConnection(source())).rejects.toMatchObject({
      message: 'Could not get an OAuth token',
      data: { code: 'AUTHORIZATION_FAILED', retryable: false },
    });
  });

  it('keeps a live stream running across token expiries and broker re-authentication', async () => {
    const topic = `tj-oauth-live-${Date.now()}`;
    const service = new KafkaQueryService();
    await service.run(source(), { operation: 'produce', topic, value: '{"i":0}' });

    const controller = new AbortController();
    const received: any[] = [];
    const ready = jest.fn();
    const done = service.subscribe(
      source(),
      { operation: 'subscribe', topic, start_from: 'latest', value_format: 'json' },
      'id',
      'u',
      {
        signal: controller.signal,
        limits: { maxInitialMessages: 100 },
        emit: (m: any[]) => received.push(...m),
        reportDropped: jest.fn(),
        ready,
      }
    );
    await sleep(3000);
    expect(ready).toHaveBeenCalledTimes(1);
    const before = requests.length;

    // Past two token lifetimes: every connection re-authenticates every 10 s and needs a current token.
    for (let i = 1; i <= 4; i++) {
      await sleep(10_000);
      await service.run(source(), { operation: 'produce', topic, value: `{"i":${i}}` });
    }
    await sleep(3000);

    expect(received.map((m) => m.value)).toEqual([{ i: 1 }, { i: 2 }, { i: 3 }, { i: 4 }]);
    // The streaming consumer itself asked for fresh tokens, beyond the one per produce.
    expect(requests.length - before).toBeGreaterThan(4);
    controller.abort();
    await expect(done).resolves.toBeUndefined();
  }, 90_000);

  it('survives a token endpoint that starts refusing during a live stream', async () => {
    const topic = `tj-oauth-refused-${Date.now()}`;
    const service = new KafkaQueryService();
    await service.run(source(), { operation: 'produce', topic, value: '{"i":0}' });

    const controller = new AbortController();
    const done = service.subscribe(
      source(),
      { operation: 'subscribe', topic, start_from: 'latest', value_format: 'json' },
      'id',
      'u',
      {
        signal: controller.signal,
        limits: { maxInitialMessages: 100 },
        emit: jest.fn(),
        reportDropped: jest.fn(),
        ready: jest.fn(),
      }
    );
    const settled = done.then(
      () => 'ended',
      (error) => error?.data?.code
    );
    await sleep(3000);
    const before = requests.length;
    refuse = true;

    // Long enough for the consumer to ask for a new token and be refused, then for the old token to expire.
    await sleep(TOKEN_LIFETIME_S * 1000 + 10_000);
    expect(requests.length).toBeGreaterThan(before);
    controller.abort();
    // The refused refresh reaches this test instead of crashing the process; once the token expires the stream ends
    // with an authorization error or, if it outlived the refusal window, ends on abort.
    expect(['ended', 'AUTHORIZATION_FAILED']).toContain(await settled);
  }, 60_000);
});
