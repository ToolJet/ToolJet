// plugins/packages/kafka/lib/index.ts
import { ConnectionTestResult, QueryError, QueryResult, QueryService } from '@tooljet-plugins/common';
import { KafkaAdapter } from './adapter';
import { buildClientConfig, parseBrokers } from './config';
import { assertBrokersAllowed } from './brokers';
import { isTopicAllowed } from './topics';
import { QueryOptions, SourceOptions } from './types';
import { createRdKafkaAdapter } from './rdkafka-adapter';

export function assertTopicAllowed(topic: string, sourceOptions: SourceOptions): void {
  if (!topic) throw new QueryError('Topic is required', 'Enter a topic', { code: 'TOPIC_REQUIRED', retryable: false });
  if (!isTopicAllowed(topic, sourceOptions.allowed_topics)) {
    throw new QueryError('Topic is not in the allowed topics', `"${topic}" is not allowed by this data source`, {
      code: 'TOPIC_NOT_ALLOWED',
      retryable: false,
    });
  }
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

    const producer = await this.adapter.connectProducer(buildClientConfig(sourceOptions));
    try {
      await assertBrokersAllowed(await producer.getBrokerHosts());
      const headers = (queryOptions.headers || []).filter(([k]) => k).map(([k, v]) => ({ [k]: v ?? '' }));
      await producer
        .produce(queryOptions.topic, queryOptions.key || null, String(queryOptions.value ?? ''), headers)
        .catch((error) => {
          throw new QueryError('Message could not be produced', error?.message, {});
        });
      return { status: 'ok', data: { topic: queryOptions.topic, produced: 1 } };
    } finally {
      await producer.disconnect().catch(() => undefined);
    }
  }

  async testConnection(sourceOptions: SourceOptions): Promise<ConnectionTestResult> {
    await assertBrokersAllowed(parseBrokers(sourceOptions.brokers));
    const consumer = await this.adapter.connectConsumer(buildClientConfig(sourceOptions)).catch((error) => {
      throw new QueryError('Connection could not be established', error?.message, {});
    });
    try {
      await assertBrokersAllowed(await consumer.getBrokerHosts());
      return { status: 'ok' };
    } finally {
      await consumer.disconnect().catch(() => undefined);
    }
  }
}
