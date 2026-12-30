// The real KafkaAdapter on @confluentinc/kafka-javascript (node-rdkafka style API). API shapes and quirks are recorded
// in docs/superpowers/plans/2026-12-28-kafka-spike-notes.md.
import * as Kafka from '@confluentinc/kafka-javascript';
import { ConsumeFailureKind, KafkaAdapter, KafkaConsumerHandle, KafkaProducerHandle, RawKafkaMessage } from './adapter';

// Bounds connect, metadata, watermark and delivery waits. The connect timeout is what bounds a pending connect (the
// socket setup timeout alone does not), and a disconnect cannot cancel a pending connect, so it is kept short.
const TIMEOUT_MS = 10_000;
// Pull loop. consume(n, cb) runs on libuv's shared threadpool (4 threads by default, also used by fs, dns.lookup and
// crypto), so it is called with a 0 ms timeout and never blocks a pool thread. An empty batch waits
// CONSUME_IDLE_POLL_MS on a timer before the next pull; an error that is retried waits CONSUME_ERROR_BACKOFF_MS.
const CONSUME_BATCH = 100;
const CONSUME_IDLE_POLL_MS = 100;
const CONSUME_ERROR_BACKOFF_MS = 1_000;

// Errors from `event.error` arrive with code -1 and only the message tells them apart (seen against a real broker), so
// both the code and the message are checked.
const TOPIC_GONE_CODES = new Set([
  3, // UNKNOWN_TOPIC_OR_PART
  -188, // _UNKNOWN_TOPIC
  -190, // _UNKNOWN_PARTITION
  100, // UNKNOWN_TOPIC_ID
]);
const TOPIC_GONE_MESSAGE = /unknown (topic|partition)/i;
// Errors that will not heal on their own. Everything else (code -1 "all broker connections are down", transport
// failures) is retried inside librdkafka and arrives as a flood of events, so it is not forwarded.
const NON_RECOVERABLE_CODES = new Set([
  -169, // _AUTHENTICATION
  29, // TOPIC_AUTHORIZATION_FAILED
  -150, // _FATAL
]);
const NON_RECOVERABLE_MESSAGE = /authentication|authorization failed/i;
const UNAUTHORIZED_CODES = new Set([-169, 29]);
// Group authorization failures come from the coordinator query that group.id triggers. assign() needs no group
// permission, so a principal without a group ACL can still stream: these errors must not end the stream.
const GROUP_AUTHORIZATION_FAILED = 30;
const GROUP_AUTHORIZATION_MESSAGE = /group authorization/i;

export const mayMeanTopicGone = (error: any): boolean =>
  TOPIC_GONE_CODES.has(error?.code) || TOPIC_GONE_MESSAGE.test(error?.message);

export const isNonRecoverable = (error: any): boolean => {
  if (error?.code === GROUP_AUTHORIZATION_FAILED || GROUP_AUTHORIZATION_MESSAGE.test(error?.message)) return false;
  return !!error?.isFatal || NON_RECOVERABLE_CODES.has(error?.code) || NON_RECOVERABLE_MESSAGE.test(error?.message);
};

/** For an error isNonRecoverable accepts: refused credentials or ACLs, or a client that cannot go on. */
export const nonRecoverableKind = (error: any): Exclude<ConsumeFailureKind, 'transient'> =>
  UNAUTHORIZED_CODES.has(error?.code) || NON_RECOVERABLE_MESSAGE.test(error?.message) ? 'unauthorized' : 'fatal';

const KafkaLib: any = (Kafka as any).default ?? Kafka;

/**
 * Drops undefined and null values: the client turns them into the string "undefined" (a SASL username that was never
 * filled in would be sent as "undefined"), or rejects them for numeric properties.
 */
export function toLibrdkafkaConfig(config: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {
    'socket.connection.setup.timeout.ms': TIMEOUT_MS,
    // Delivers librdkafka's log lines as event.log, the only place refused SASL credentials show up (connectClient).
    event_cb: true,
  };
  for (const [key, value] of Object.entries(config)) {
    if (value !== undefined && value !== null) clean[key] = value;
  }
  return clean;
}

/**
 * The client emits `error` only when an OAUTHBEARER token refresh fails, from inside a promise, so with no listener the
 * process exits. librdkafka keeps the current token and retries the refresh; if the token expires first, the broker's
 * authentication failure ends the stream through `event.error`.
 */
export function handleClientErrors(client: { on(event: 'error', listener: (error: any) => void): unknown }): void {
  client.on('error', (error) => console.warn(`Kafka client error: ${error?.message}`));
}

const call = <T>(fn: (cb: (err: any, res: T) => void) => void): Promise<T> =>
  new Promise((resolve, reject) => fn((err, res) => (err ? reject(err) : resolve(res))));

const disconnectClient = (client: any): Promise<void> =>
  new Promise<void>((resolve) => {
    try {
      client.disconnect(() => resolve());
    } catch {
      resolve();
    }
  });

// librdkafka reports refused SASL credentials only as a FAIL log line (no event.error), then retries until the connect
// times out with "broker transport failure". Measured against a SASL PLAIN broker: the log line arrives in about 300 ms.
const SASL_AUTH_FAILED = /SASL authentication error.*?(?=\s*\(after |$)/;
const AUTHENTICATION_CODE = -169; // _AUTHENTICATION, which isNonRecoverable and nonRecoverableKind read as unauthorized

/**
 * Connects and resolves once the initial metadata request succeeds. Failure is read from the connect callback, or from
 * the log line of a refused SASL login, which fails at once: `event.error` fires repeatedly with generic codes while
 * librdkafka retries.
 */
export async function connectClient(client: any): Promise<void> {
  let onLog: (log: any) => void = () => undefined;
  const refused = new Promise<never>((_, reject) => {
    onLog = (log) => {
      const reason = SASL_AUTH_FAILED.exec(log?.message ?? '')?.[0];
      if (reason) reject(Object.assign(new Error(reason), { code: AUTHENTICATION_CODE }));
    };
  });
  client.on('event.log', onLog);
  try {
    await Promise.race([call((cb) => client.connect({ allTopics: false, timeout: TIMEOUT_MS }, cb)), refused]);
  } catch (error) {
    // Release the native handle; librdkafka would otherwise keep retrying the bootstrap brokers. A disconnect waits
    // for a pending connect to time out, so a refused login does not wait for it.
    const disconnected = disconnectClient(client);
    if (error?.code !== AUTHENTICATION_CODE) await disconnected;
    throw error;
  } finally {
    client.removeListener('event.log', onLog);
  }
}

async function getBrokerHosts(client: any): Promise<Array<{ host: string; port: number }>> {
  const metadata: any = await call((cb) => client.getMetadata({ allTopics: false, timeout: TIMEOUT_MS }, cb));
  return (metadata?.brokers ?? []).map((b: any) => ({ host: b.host, port: b.port }));
}

export function createRdKafkaAdapter(): KafkaAdapter {
  return {
    async connectConsumer(config): Promise<KafkaConsumerHandle> {
      const consumer = new KafkaLib.KafkaConsumer(
        toLibrdkafkaConfig({
          // Test connection passes no group.id, and the consumer will not connect without one. Partitions are only
          // ever assign()ed and offsets never committed, so the group is never joined or created on the broker.
          // librdkafka still looks up the group coordinator; on a cluster with ACLs that lookup can fail with
          // "Group authorization failed", which the pull loop below ignores because assign() needs no group ACL.
          'group.id': 'tooljet',
          'enable.auto.commit': false,
          // The topic is confirmed to exist before consuming, so a missing one is not waited on for 30 s.
          'topic.metadata.propagation.max.ms': 5_000,
          ...config,
        }),
        { 'auto.offset.reset': 'latest' }
      );
      handleClientErrors(consumer);
      await connectClient(consumer);
      let disconnecting: Promise<void> | null = null;
      let pullTimer: NodeJS.Timeout | null = null;

      const partitionIds = async (topic: string): Promise<number[]> => {
        // allTopics defaults to true, which returns every topic and never reports an unknown one.
        const metadata: any = await call((cb) =>
          consumer.getMetadata({ topic, allTopics: false, timeout: TIMEOUT_MS }, cb)
        );
        const entry = (metadata?.topics ?? []).find((t: any) => t.name === topic);
        return (entry?.partitions ?? []).map((p: any) => p.id);
      };

      return {
        getBrokerHosts: () => getBrokerHosts(consumer),

        async getPartitions(topic) {
          const ids = await partitionIds(topic);
          return Promise.all(
            ids.map(async (partition) => {
              const w: any = await call((cb) => consumer.queryWatermarkOffsets(topic, partition, TIMEOUT_MS, cb));
              return { partition, low: w.lowOffset, high: w.highOffset };
            })
          );
        },

        assignAndConsume(topic, starts, handlers) {
          let finished = false;
          let checkingTopic = false;
          const finish = (done: () => void) => {
            if (finished) return;
            finished = true;
            done();
          };
          // "Unknown topic or partition" also shows up transiently (e.g. during a leader change), so the stream only
          // ends once metadata confirms the topic is gone. A failed lookup (broker down) is left to librdkafka's retry.
          const endIfTopicGone = () => {
            if (checkingTopic || finished || disconnecting) return;
            checkingTopic = true;
            partitionIds(topic).then(
              (ids) => {
                checkingTopic = false;
                if (ids.length === 0) finish(() => handlers.onEnd());
              },
              () => (checkingTopic = false)
            );
          };
          const onError = (error: any) => {
            if (finished || disconnecting) return;
            if (mayMeanTopicGone(error)) endIfTopicGone();
            else if (isNonRecoverable(error)) finish(() => handlers.onError(error, nonRecoverableKind(error)));
          };

          // A pull loop rather than flowing consume(): the flowing loop stops for good on any consume error other
          // than unknown topic / topic authorization (e.g. a group authorization failure from the coordinator lookup)
          // and reports it only on disconnect. consume(n, cb) reports each error with its real code and the loop
          // decides whether to go on.
          const schedulePull = (delayMs: number) => {
            if (!finished && !disconnecting) pullTimer = setTimeout(pull, delayMs);
          };
          const pull = () => {
            pullTimer = null;
            if (finished || disconnecting) return;
            try {
              consumer.consume(CONSUME_BATCH, (error: any, messages: RawKafkaMessage[]) => {
                if (finished || disconnecting) return;
                if (error) {
                  onError(error);
                  schedulePull(CONSUME_ERROR_BACKOFF_MS);
                  return;
                }
                const batch = messages ?? [];
                for (const message of batch) {
                  if (finished || disconnecting) return;
                  handlers.onMessage(message);
                }
                // More may be ready right away after a non-empty batch; an empty one means the stream is idle.
                if (batch.length > 0) setImmediate(pull);
                else schedulePull(CONSUME_IDLE_POLL_MS);
              });
            } catch (error) {
              // Throws only on a client in a bad state (e.g. no longer connected). This client does not recover, but
              // a new connection may, so it is reported as transient.
              if (!disconnecting) finish(() => handlers.onError(error, 'transient'));
            }
          };

          // Transient errors (code -1) arrive here; they are retried by librdkafka and mostly ignored by onError.
          consumer.on('event.error', onError);
          // The library sends unknown-topic and topic-authorization consume errors here in flowing mode; listened to
          // as well in case they arrive this way.
          consumer.on('warning', onError);
          // Non-blocking: a call returns what is already fetched (up to CONSUME_BATCH) and never waits.
          consumer.setDefaultConsumeTimeout(0);
          // assign() only, never subscribe() or commit(): the group is never joined.
          consumer.assign(starts.map((s) => ({ topic, partition: s.partition, offset: s.offset })));
          pull();
        },

        disconnect() {
          // Idempotent: a second librdkafka disconnect would emit `disconnected` again.
          if (pullTimer) clearTimeout(pullTimer);
          disconnecting ??= disconnectClient(consumer);
          return disconnecting;
        },
      };
    },

    async connectProducer(config): Promise<KafkaProducerHandle> {
      const producer = new KafkaLib.Producer({
        ...toLibrdkafkaConfig(config),
        // Fail an undeliverable message within the timeout instead of librdkafka's 5 minute default.
        'message.timeout.ms': TIMEOUT_MS,
        dr_cb: true,
      });
      handleClientErrors(producer);
      await connectClient(producer);
      producer.setPollInterval(50);

      const pending = new Map<number, { resolve: () => void; reject: (error: any) => void }>();
      let nextId = 0;
      producer.on('delivery-report', (error: any, report: any) => {
        const waiter = pending.get(report?.opaque);
        if (!waiter) return;
        pending.delete(report.opaque);
        if (error) waiter.reject(error);
        else waiter.resolve();
      });
      let disconnecting: Promise<void> | null = null;

      return {
        getBrokerHosts: () => getBrokerHosts(producer),

        async produce(topic, key, value, headers) {
          const id = ++nextId;
          const delivered = new Promise<void>((resolve, reject) => pending.set(id, { resolve, reject }));
          try {
            producer.produce(topic, null, Buffer.from(value), key, Date.now(), id, headers);
          } catch (error) {
            pending.delete(id);
            throw error;
          }
          // `message.timeout.ms` makes librdkafka report a failure in time; this guard covers a report that never comes.
          let timer: NodeJS.Timeout;
          const guard = new Promise<never>((_, reject) => {
            timer = setTimeout(() => {
              pending.delete(id);
              reject(new Error('Timed out waiting for the broker to acknowledge the message'));
            }, TIMEOUT_MS + 5_000);
          });
          try {
            await Promise.race([delivered, guard]);
          } finally {
            clearTimeout(timer);
          }
        },

        disconnect() {
          disconnecting ??= (async () => {
            producer.setPollInterval(0);
            await disconnectClient(producer);
          })();
          return disconnecting;
        },
      };
    },
  };
}
