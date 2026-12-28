// plugins/packages/kafka/__tests__/integration.test.ts
// Opt-in, against a real broker (auto topic creation on, as in the apache/kafka image):
//   docker run -d --name kafka-it -p 9092:9092 apache/kafka:3.9.0
//   KAFKA_TEST_BROKERS=localhost:9092 SSRF_PROTECTION_ENABLED=false npx jest packages/kafka/__tests__/integration.test.ts
import * as Kafka from '@confluentinc/kafka-javascript';
import KafkaQueryService from '../lib';

const brokers = process.env.KAFKA_TEST_BROKERS;
const maybe = brokers ? describe : describe.skip;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

maybe('Kafka plugin against a real broker', () => {
  const source = { brokers, sasl_mechanism: 'none' as const, tls_enabled: false };
  const context = (signal: AbortSignal, received: any[]) => ({
    signal,
    limits: { maxInitialMessages: 100 },
    emit: (m: any[]) => received.push(...m),
    reportDropped: jest.fn(),
  });

  it('connects, produces, and streams the last N messages then live ones', async () => {
    const topic = `tj-it-${Date.now()}`;
    const service = new KafkaQueryService();
    await expect(service.testConnection(source)).resolves.toEqual({ status: 'ok' });
    // The first produce creates the topic.
    for (let i = 0; i < 3; i++) {
      await service.run(source, { operation: 'produce', topic, key: `k${i}`, value: `{"i":${i}}` });
    }

    const controller = new AbortController();
    const received: any[] = [];
    const done = service.subscribe(
      source,
      { operation: 'subscribe', topic, start_from: 'last_n', last_n: 2, value_format: 'json' },
      'id',
      'u',
      context(controller.signal, received)
    );
    await sleep(3000);
    await service.run(source, {
      operation: 'produce',
      topic,
      key: 'live',
      value: '{"i":99}',
      headers: [['x-a', '1']],
    });
    await sleep(3000);
    controller.abort();
    await done;

    expect(received.map((m) => m.value.i)).toEqual([1, 2, 99]);
    expect(received[2].key).toBe('live');
    expect(received[2].headers).toEqual({ 'x-a': '1' });
  }, 30_000);

  it('rejects a topic that does not exist', async () => {
    const topic = `tj-it-missing-${Date.now()}`;
    const service = new KafkaQueryService();
    const controller = new AbortController();
    await expect(
      service.subscribe(source, { operation: 'subscribe', topic }, 'id', 'u', context(controller.signal, []))
    ).rejects.toMatchObject({ data: { code: 'TOPIC_NOT_FOUND' } });
  }, 30_000);

  it('ends the stream when the topic is deleted', async () => {
    const topic = `tj-it-deleted-${Date.now()}`;
    const service = new KafkaQueryService();
    await service.run(source, { operation: 'produce', topic, value: '{}' });

    const controller = new AbortController();
    const done = service.subscribe(
      source,
      { operation: 'subscribe', topic },
      'id',
      'u',
      context(controller.signal, [])
    );
    await sleep(2000);
    const admin = (Kafka as any).AdminClient.create({ 'bootstrap.servers': brokers });
    await new Promise<void>((resolve, reject) =>
      admin.deleteTopic(topic, 10_000, (err) => (err ? reject(err) : resolve()))
    );
    admin.disconnect();

    let timer: NodeJS.Timeout;
    const outcome = await Promise.race([
      done.then(() => 'ended'),
      new Promise((r) => (timer = setTimeout(() => r('still running'), 20_000))),
    ]);
    clearTimeout(timer);
    controller.abort();
    await done.catch(() => undefined);
    expect(outcome).toBe('ended');
  }, 40_000);

  it('fails a produce the broker does not acknowledge', async () => {
    const service = new KafkaQueryService();
    await expect(
      service.run(source, { operation: 'produce', topic: 'not a valid topic name!', value: '{}' })
    ).rejects.toMatchObject({ message: 'Message could not be produced' });
  }, 40_000);

  it('fails a connection to an unreachable broker within the connect timeout', async () => {
    const service = new KafkaQueryService();
    const started = Date.now();
    await expect(service.testConnection({ ...source, brokers: 'localhost:9' })).rejects.toMatchObject({
      message: 'Connection could not be established',
    });
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 30_000);
});

// Opt-in, against a broker with StandardAuthorizer where the client's principal may not use the consumer group:
//   KAFKA_AUTHORIZER_CLASS_NAME=org.apache.kafka.metadata.authorizer.StandardAuthorizer,
//   KAFKA_ALLOW_EVERYONE_IF_NO_ACL_FOUND=true, then
//   kafka-acls.sh --add --deny-principal User:ANONYMOUS --operation All --group tooljet-stream  (the group subscribe uses)
//   KAFKA_TEST_ACL_BROKERS=localhost:9392 SSRF_PROTECTION_ENABLED=false npx jest packages/kafka/__tests__/integration.test.ts
const aclBrokers = process.env.KAFKA_TEST_ACL_BROKERS;
const maybeAcl = aclBrokers ? describe : describe.skip;

maybeAcl('Kafka plugin against a broker that denies the consumer group', () => {
  const source = { brokers: aclBrokers, sasl_mechanism: 'none' as const, tls_enabled: false };

  it('still streams, because assign() needs no group permission', async () => {
    const topic = `tj-it-acl-${Date.now()}`;
    const service = new KafkaQueryService();
    await service.run(source, { operation: 'produce', topic, value: '{"i":0}' });

    const controller = new AbortController();
    const received: any[] = [];
    const onError = jest.fn();
    const done = service
      .subscribe(source, { operation: 'subscribe', topic, value_format: 'json' }, 'id', 'u', {
        signal: controller.signal,
        limits: { maxInitialMessages: 100 },
        emit: (m) => received.push(...m),
        reportDropped: jest.fn(),
      })
      .catch(onError);
    await sleep(3000);
    for (let i = 1; i <= 5; i++) {
      await service.run(source, { operation: 'produce', topic, value: `{"i":${i}}` });
      await sleep(500);
    }
    await sleep(2000);
    controller.abort();
    await done;

    expect(onError).not.toHaveBeenCalled();
    expect(received.map((m) => m.value.i)).toEqual([1, 2, 3, 4, 5]);
  }, 40_000);
});
