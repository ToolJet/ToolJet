// plugins/packages/kafka/lib/subscribe.ts
import { QueryError, SubscribeContext } from '@tooljet-plugins/common';
import { KafkaAdapter } from './adapter';
import { buildClientConfig, parseBrokers } from './config';
import { assertBrokersAllowed } from './brokers';
import { computeStartOffsets } from './offsets';
import { matchesKeyFilter, toStreamMessage } from './messages';
import { QueryOptions, SourceOptions } from './types';

const connectFailed = (error: any): never => {
  throw new QueryError('Could not connect to Kafka', error?.message, { code: 'CONNECT_FAILED', retryable: false });
};

const sourceError = (error: any) =>
  new QueryError('Kafka stream failed', error?.message, { code: 'SOURCE_ERROR', retryable: true });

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
  try {
    brokers = parseBrokers(sourceOptions.brokers);
  } catch (error) {
    throw new QueryError(error.message, error.description, { code: 'CONNECT_FAILED', retryable: false });
  }
  await assertBrokersAllowed(brokers);

  // No consumer group membership: partitions are assigned directly and offsets are never committed.
  // librdkafka still wants a group.id; with assign() and auto-commit off it is never joined (verified in Task 0).
  const consumer = await adapter
    .connectConsumer({
      ...buildClientConfig(sourceOptions),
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
    if (skipped > 0) context.reportDropped(skipped);

    const valueFormat = queryOptions.value_format === 'string' ? 'string' : 'json';
    await new Promise<void>((resolve, reject) => {
      const settle = (done: () => void) => {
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
            onError: (error) => settle(() => reject(sourceError(error))),
            onEnd: () => settle(resolve),
          }
        );
      } catch (error) {
        settle(() => reject(sourceError(error)));
      }
    });
  } finally {
    await consumer.disconnect().catch(() => undefined);
  }
}
