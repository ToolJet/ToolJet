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

/**
 * Why consuming stopped. `unauthorized`: authentication or authorization was refused. `fatal`: the client cannot
 * continue. Neither heals by reconnecting. `transient`: the client got into a bad state; a new connection may work.
 */
export type ConsumeFailureKind = 'unauthorized' | 'fatal' | 'transient';

export interface ConsumeHandlers {
  onMessage(message: RawKafkaMessage): void;
  onError(error: Error, kind: ConsumeFailureKind): void;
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
