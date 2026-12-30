import { ConnectionTestResult, QueryError, QueryResult, QueryService, SubscribeContext } from '@tooljet-plugins/common';
import { KafkaAdapter } from './adapter';
import { parseBrokers, prepareClientConfig } from './config';
import { assertAdvertisedBrokersAllowed, assertBrokersAllowed } from './brokers';
import { isTopicAllowed } from './topics';
import { QueryOptions, SourceOptions } from './types';
import { createRdKafkaAdapter } from './rdkafka-adapter';
import { runSubscription } from './subscribe';

export function assertTopicAllowed(topic: string, sourceOptions: SourceOptions): void {
  if (!topic) throw new QueryError('Topic is required', 'Enter a topic', { code: 'TOPIC_REQUIRED', retryable: false });
  if (!isTopicAllowed(topic, sourceOptions.allowed_topics)) {
    throw new QueryError('Topic is not in the allowed topics', `Topic ${topic} is not allowed by this data source`, {
      code: 'TOPIC_NOT_ALLOWED',
      retryable: false,
    });
  }
}

/** Text as is; anything else (an object, a number) as JSON; nothing as an empty string. */
function toText(value: unknown): string {
  if (value === undefined || value === null) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
}

export default class KafkaQueryService implements QueryService {
  // ToolJet instantiates plugins with `new allPlugins[kind]()`, so the real adapter is the default.
  constructor(private readonly adapter: KafkaAdapter = createRdKafkaAdapter()) {}

  async run(sourceOptions: SourceOptions, queryOptions: QueryOptions): Promise<QueryResult> {
    if (queryOptions.operation === 'subscribe') {
      throw new QueryError('Subscribe runs as a live stream', 'Run this query from an app to start the stream', {});
    }
    if (queryOptions.operation !== 'produce') {
      throw new QueryError('Unknown operation', `Operation "${queryOptions.operation}" is not supported`, {});
    }
    assertTopicAllowed(queryOptions.topic, sourceOptions);
    await assertBrokersAllowed(parseBrokers(sourceOptions.brokers));

    const producer = await this.adapter.connectProducer(await prepareClientConfig(sourceOptions));
    try {
      await assertBrokersAllowed(await producer.getBrokerHosts());
      const headers = (queryOptions.headers || []).filter(([k]) => k).map(([k, v]) => ({ [k]: toText(v) }));
      await producer
        .produce(queryOptions.topic, toText(queryOptions.key) || null, toText(queryOptions.value), headers)
        .catch((error) => {
          throw new QueryError('Message could not be produced', error?.message, {});
        });
      return { status: 'ok', data: { topic: queryOptions.topic, produced: 1 } };
    } finally {
      await producer.disconnect().catch(() => undefined);
    }
  }

  async subscribe(
    sourceOptions: SourceOptions,
    queryOptions: QueryOptions,
    _dataSourceId: string,
    _dataSourceUpdatedAt: string,
    context: SubscribeContext
  ): Promise<void> {
    if (queryOptions.operation !== 'subscribe') {
      throw new QueryError('This operation does not stream', `Operation "${queryOptions.operation}" is not live`, {
        code: 'NOT_STREAMING',
        retryable: false,
      });
    }
    assertTopicAllowed(queryOptions.topic, sourceOptions);
    return runSubscription(this.adapter, sourceOptions, queryOptions, context);
  }

  // A producer, not a consumer: a consumer's group.id makes librdkafka contact the advertised group coordinator
  // before the advertised brokers could be checked.
  async testConnection(sourceOptions: SourceOptions): Promise<ConnectionTestResult> {
    const config = await prepareClientConfig(sourceOptions);
    await assertBrokersAllowed(parseBrokers(sourceOptions.brokers));
    await assertAdvertisedBrokersAllowed(this.adapter, config, (error: any) => {
      throw new QueryError('Connection could not be established', error?.message, {});
    });
    return { status: 'ok' };
  }
}
