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

  it('sends a value, key or header value that is not text as JSON', async () => {
    const { adapter, producer } = fakeAdapter();
    await new KafkaQueryService(adapter).run(source, {
      operation: 'produce',
      topic: 'orders',
      key: { id: 7 } as any,
      value: { id: 1, tags: ['a'] } as any,
      headers: [
        ['n', 5 as any],
        ['o', { a: 1 } as any],
        ['s', 'text'],
        ['empty', null],
      ],
    });
    expect(producer.produce).toHaveBeenCalledWith('orders', '{"id":7}', '{"id":1,"tags":["a"]}', [
      { n: '5' },
      { o: '{"a":1}' },
      { s: 'text' },
      { empty: '' },
    ]);
  });

  it('sends an empty value and no key when they are not set', async () => {
    const { adapter, producer } = fakeAdapter();
    await new KafkaQueryService(adapter).run(source, { operation: 'produce', topic: 'orders' });
    expect(producer.produce).toHaveBeenCalledWith('orders', null, '', []);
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
    ).rejects.toMatchObject({
      message: 'Topic is not in the allowed topics',
      // The Debugger quotes a text description, so a quoted topic inside it would show doubled quotes.
      description: 'Topic orders is not allowed by this data source',
    });
  });

  it('tells the builder that subscribe runs as a stream', async () => {
    const { adapter } = fakeAdapter();
    await expect(
      new KafkaQueryService(adapter).run(source, { operation: 'subscribe', topic: 'orders' })
    ).rejects.toThrow('Subscribe runs as a live stream');
  });
});

describe('KafkaQueryService.testConnection', () => {
  it('connects a producer, checks advertised brokers and disconnects, never creating a consumer', async () => {
    const { adapter, producer } = fakeAdapter();
    await expect(new KafkaQueryService(adapter).testConnection(source)).resolves.toEqual({ status: 'ok' });
    expect(producer.getBrokerHosts).toHaveBeenCalled();
    expect(producer.disconnect).toHaveBeenCalled();
    // A consumer has a group.id, which makes librdkafka contact the advertised group coordinator.
    expect(adapter.connectConsumer).not.toHaveBeenCalled();
  });

  it('fails when the cluster advertises a blocked broker', async () => {
    const { adapter, producer } = fakeAdapter();
    producer.getBrokerHosts.mockResolvedValue([{ host: '169.254.169.254', port: 9092 }]);
    await expect(new KafkaQueryService(adapter).testConnection(source)).rejects.toThrow('169.254.169.254');
    expect(producer.disconnect).toHaveBeenCalled();
  });

  it('reports a connect failure', async () => {
    const { adapter } = fakeAdapter();
    (adapter.connectProducer as jest.Mock).mockRejectedValue(new Error('Local: Authentication failure'));
    await expect(new KafkaQueryService(adapter).testConnection(source)).rejects.toMatchObject({
      message: 'Connection could not be established',
      description: 'Local: Authentication failure',
    });
  });

  it('refuses an OAuth token URL that points at a blocked address, before connecting', async () => {
    const { adapter } = fakeAdapter();
    const blocked = {
      ...source,
      sasl_mechanism: 'oauthbearer' as const,
      access_token_url: 'http://169.254.169.254/token',
      client_id: 'svc',
      client_secret: 'shh',
    };
    await expect(new KafkaQueryService(adapter).testConnection(blocked)).rejects.toMatchObject({
      message: 'Could not get an OAuth token',
    });
    await expect(
      new KafkaQueryService(adapter).run(blocked, { operation: 'produce', topic: 'orders', value: 'x' })
    ).rejects.toMatchObject({ message: 'Could not get an OAuth token' });
    expect(adapter.connectProducer).not.toHaveBeenCalled();
  });

  it('refuses an invalid client ID', async () => {
    const { adapter } = fakeAdapter();
    await expect(new KafkaQueryService(adapter).testConnection({ ...source, kafka_client_id: 'x;y' })).rejects.toThrow(
      'Client ID'
    );
    expect(adapter.connectProducer).not.toHaveBeenCalled();
  });
});
