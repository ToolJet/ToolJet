// plugins/packages/kafka/__tests__/run.test.ts
import KafkaQueryService from '../lib';
import { KafkaAdapter } from '../lib/adapter';

function fakeAdapter(overrides: Partial<Record<string, jest.Mock>> = {}) {
  const producer = {
    getBrokerHosts: jest.fn().mockResolvedValue([{ host: '8.8.8.8', port: 9092 }]),
    produce: jest.fn().mockResolvedValue(undefined),
    disconnect: jest.fn().mockResolvedValue(undefined),
  };
  const consumer = {
    getBrokerHosts: jest.fn().mockResolvedValue([{ host: '8.8.8.8', port: 9092 }]),
    getPartitions: jest.fn(),
    assignAndConsume: jest.fn(),
    disconnect: jest.fn().mockResolvedValue(undefined),
  };
  const adapter: KafkaAdapter = {
    connectProducer: jest.fn().mockResolvedValue(producer),
    connectConsumer: jest.fn().mockResolvedValue(consumer),
    ...overrides,
  } as any;
  return { adapter, producer, consumer };
}

const source = { brokers: '8.8.8.8:9092', sasl_mechanism: 'none' as const, tls_enabled: false };

describe('KafkaQueryService.run', () => {
  it('produces a message and disconnects', async () => {
    const { adapter, producer } = fakeAdapter();
    const result = await new KafkaQueryService(adapter).run(source, {
      operation: 'produce',
      topic: 'orders',
      key: 'k1',
      value: '{"id":1}',
      headers: [['h', 'v']],
    });
    expect(producer.produce).toHaveBeenCalledWith('orders', 'k1', '{"id":1}', [{ h: 'v' }]);
    expect(producer.disconnect).toHaveBeenCalled();
    expect(result).toEqual({ status: 'ok', data: { topic: 'orders', produced: 1 } });
  });

  it('does not produce when the cluster advertises a blocked broker', async () => {
    const { adapter, producer } = fakeAdapter();
    producer.getBrokerHosts.mockResolvedValue([{ host: '169.254.169.254', port: 9092 }]);
    await expect(
      new KafkaQueryService(adapter).run(source, { operation: 'produce', topic: 'orders', value: 'x' })
    ).rejects.toThrow('169.254.169.254');
    expect(producer.produce).not.toHaveBeenCalled();
    expect(producer.disconnect).toHaveBeenCalled();
  });

  it('refuses a topic outside the allowlist', async () => {
    const { adapter } = fakeAdapter();
    await expect(
      new KafkaQueryService(adapter).run(
        { ...source, allowed_topics: 'audit.*' },
        { operation: 'produce', topic: 'orders', value: 'x' }
      )
    ).rejects.toThrow('not in the allowed topics');
  });

  it('tells the builder that subscribe runs as a stream', async () => {
    const { adapter } = fakeAdapter();
    await expect(
      new KafkaQueryService(adapter).run(source, { operation: 'subscribe', topic: 'orders' })
    ).rejects.toThrow('Subscribe runs as a live stream');
  });
});

describe('KafkaQueryService.testConnection', () => {
  it('connects, checks advertised brokers and disconnects', async () => {
    const { adapter, consumer } = fakeAdapter();
    await expect(new KafkaQueryService(adapter).testConnection(source)).resolves.toEqual({ status: 'ok' });
    expect(consumer.getBrokerHosts).toHaveBeenCalled();
    expect(consumer.disconnect).toHaveBeenCalled();
  });
});
