// plugins/packages/kafka/lib/adapter.ts
// The only seam between plugin logic and the Kafka client library. Everything else is unit tested with a fake.
export interface PartitionWatermarks {
  partition: number;
  low: number;
  high: number; // offset of the NEXT message to be written
}

export interface RawKafkaMessage {
  topic: string;
  partition: number;
  offset: number;
  timestamp?: number;
  key?: Buffer | string | null;
  value?: Buffer | null;
  headers?: Array<Record<string, Buffer | string>>;
}

export interface ConsumeHandlers {
  onMessage(message: RawKafkaMessage): void;
  onError(error: Error): void;
  /** The source ended on its own, e.g. the topic was deleted. */
  onEnd(): void;
}

export interface KafkaConsumerHandle {
  getBrokerHosts(): Promise<Array<{ host: string; port: number }>>;
  /** Empty array when the topic does not exist. */
  getPartitions(topic: string): Promise<PartitionWatermarks[]>;
  assignAndConsume(
    topic: string,
    starts: Array<{ partition: number; offset: number }>,
    handlers: ConsumeHandlers
  ): void;
  disconnect(): Promise<void>;
}

export interface KafkaProducerHandle {
  getBrokerHosts(): Promise<Array<{ host: string; port: number }>>;
  produce(topic: string, key: string | null, value: string, headers: Array<Record<string, string>>): Promise<void>;
  disconnect(): Promise<void>;
}

export interface KafkaAdapter {
  connectConsumer(config: Record<string, unknown>): Promise<KafkaConsumerHandle>;
  connectProducer(config: Record<string, unknown>): Promise<KafkaProducerHandle>;
}
