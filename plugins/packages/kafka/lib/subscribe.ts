import { QueryError, SubscribeContext } from '@tooljet-plugins/common';
import { ConsumeFailureKind, KafkaAdapter } from './adapter';
import { parseBrokers, prepareClientConfig } from './config';
import { assertAdvertisedBrokersAllowed, assertBrokersAllowed } from './brokers';
import { computeStartOffsets } from './offsets';
import { matchesKeyFilter, toStreamMessage } from './messages';
import { QueryOptions, SourceOptions } from './types';
import { isNonRecoverable, nonRecoverableKind } from './rdkafka-adapter';

// Refused credentials keep AUTHORIZATION_FAILED, so they do not read as an unreachable broker.
const connectFailed = (error: any): never => {
  const failure = isNonRecoverable(error)
    ? FAILURES[nonRecoverableKind(error)]
    : { code: 'CONNECT_FAILED', retryable: false };
  throw new QueryError('Could not connect to Kafka', error?.message, failure);
};

// Only a transient failure is worth a reconnect: refused credentials or ACLs would fail the same way every time.
const FAILURES: Record<ConsumeFailureKind, { code: string; retryable: boolean }> = {
  unauthorized: { code: 'AUTHORIZATION_FAILED', retryable: false },
  fatal: { code: 'FATAL_ERROR', retryable: false },
  transient: { code: 'SOURCE_ERROR', retryable: true },
};

const sourceError = (error: any, kind: ConsumeFailureKind) =>
  new QueryError('Kafka stream failed', error?.message, FAILURES[kind]);

/** Resolves when the source ends or context.signal aborts; an abort wins over any failure it races with. */
export async function runSubscription(
  adapter: KafkaAdapter,
  sourceOptions: SourceOptions,
  queryOptions: QueryOptions,
  context: SubscribeContext
): Promise<void> {
  if (context.signal.aborted) return;
  try {
    await consumeTopic(adapter, sourceOptions, queryOptions, context);
  } catch (error) {
    if (!context.signal.aborted) throw error;
  }
}

async function consumeTopic(
  adapter: KafkaAdapter,
  sourceOptions: SourceOptions,
  queryOptions: QueryOptions,
  context: SubscribeContext
): Promise<void> {
  let brokers: Array<{ host: string; port: number }>;
  let config: Record<string, unknown>;
  try {
    brokers = parseBrokers(sourceOptions.brokers);
    config = await prepareClientConfig(sourceOptions);
  } catch (error) {
    // A refused OAuth token keeps its AUTHORIZATION_FAILED code; invalid settings fail the connect.
    if (error?.data?.code === 'AUTHORIZATION_FAILED') throw error;
    throw new QueryError(error.message, error.description, { code: 'CONNECT_FAILED', retryable: false });
  }
  await assertBrokersAllowed(brokers);
  // Before the consumer exists: its group.id makes librdkafka connect to the advertised group coordinator by itself.
  await assertAdvertisedBrokersAllowed(adapter, config, connectFailed);
  if (context.signal.aborted) return;

  // No consumer group membership: partitions are assigned directly and offsets are never committed.
  // librdkafka still wants a group.id; with assign() and auto-commit off it is never joined (verified in Task 0).
  const consumer = await adapter
    .connectConsumer({
      ...config,
      'group.id': 'tooljet-stream',
      'enable.auto.commit': false,
    })
    .catch(connectFailed);

  try {
    if (context.signal.aborted) return;
    await assertBrokersAllowed(await consumer.getBrokerHosts().catch(connectFailed));

    const partitions = await consumer.getPartitions(queryOptions.topic).catch(connectFailed);
    if (partitions.length === 0) {
      throw new QueryError('Topic not found', `Topic "${queryOptions.topic}" does not exist`, {
        code: 'TOPIC_NOT_FOUND',
        retryable: false,
      });
    }
    // The viewer may have left while metadata was being fetched.
    if (context.signal.aborted) return;

    const starts = computeStartOffsets({
      partitions,
      startFrom: queryOptions.start_from === 'last_n' ? 'last_n' : 'latest',
      lastN: Number(queryOptions.last_n) || 0,
      maxInitial: context.limits.maxInitialMessages,
      resumeFrom: context.resumeFrom,
    });
    const skipped = starts.reduce((sum, s) => sum + s.skipped, 0);

    const valueFormat = queryOptions.value_format === 'string' ? 'string' : 'json';
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const settle = (done: () => void) => {
        settled = true;
        context.signal.removeEventListener('abort', onAbort);
        done();
      };
      const onAbort = () => settle(resolve);
      context.signal.addEventListener('abort', onAbort, { once: true });
      try {
        consumer.assignAndConsume(
          queryOptions.topic,
          starts.map(({ partition, offset }) => ({ partition, offset })),
          {
            onMessage: (raw) => {
              // Disconnecting takes a while, and the client keeps delivering until it is done.
              if (context.signal.aborted) return;
              if (matchesKeyFilter(raw, queryOptions.key_filter)) context.emit([toStreamMessage(raw, valueFormat)]);
            },
            onError: (error, kind) => settle(() => reject(sourceError(error, kind))),
            onEnd: () => settle(resolve),
          }
        );
      } catch (error) {
        settle(() => reject(sourceError(error, 'transient')));
      }
      // Partitions are assigned: the stream is live, so the server may now tell the app it is open. Not when it
      // already failed or the viewer left during the call.
      if (settled) return;
      context.ready?.();
      if (skipped > 0) context.reportDropped(skipped);
    });
  } finally {
    await consumer.disconnect().catch(() => undefined);
  }
}
