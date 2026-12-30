import KafkaQueryService from '../lib';
import { ConsumeHandlers } from '../lib/adapter';

function setup(partitions = [{ partition: 0, low: 0, high: 10 }]) {
  let handlers: ConsumeHandlers;
  const consumer = {
    getBrokerHosts: jest.fn().mockResolvedValue([{ host: '8.8.8.8', port: 9092 }]),
    getPartitions: jest.fn().mockResolvedValue(partitions),
    assignAndConsume: jest.fn((_t, _s, h) => {
      handlers = h;
    }),
    disconnect: jest.fn().mockResolvedValue(undefined),
  };
  // Advertised brokers are checked on a producer (no group coordinator lookup) before the consumer exists.
  const producer = {
    getBrokerHosts: jest.fn().mockResolvedValue([{ host: '8.8.8.8', port: 9092 }]),
    produce: jest.fn(),
    disconnect: jest.fn().mockResolvedValue(undefined),
  };
  const adapter = {
    connectConsumer: jest.fn().mockResolvedValue(consumer),
    connectProducer: jest.fn().mockResolvedValue(producer),
  };
  const controller = new AbortController();
  const emit = jest.fn();
  const reportDropped = jest.fn();
  const ready = jest.fn();
  const context = { signal: controller.signal, limits: { maxInitialMessages: 100 }, emit, reportDropped, ready };
  return { consumer, producer, adapter, controller, emit, reportDropped, ready, context, handlers: () => handlers };
}

const source = { brokers: '8.8.8.8:9092', sasl_mechanism: 'none' as const, tls_enabled: false };
const query = {
  operation: 'subscribe' as const,
  topic: 'orders',
  start_from: 'latest' as const,
  value_format: 'json' as const,
};
const flush = () => new Promise((r) => setImmediate(r));

describe('KafkaQueryService.subscribe', () => {
  it('assigns every partition at the high watermark and emits filtered, mapped messages', async () => {
    const s = setup();
    const done = new KafkaQueryService(s.adapter as any).subscribe(
      source,
      { ...query, key_filter: 'k1' },
      'id',
      'u',
      s.context
    );
    await flush();
    expect(s.consumer.assignAndConsume).toHaveBeenCalledWith(
      'orders',
      [{ partition: 0, offset: 10 }],
      expect.any(Object)
    );
    s.handlers().onMessage({ topic: 'orders', partition: 0, offset: 10, key: 'k1', value: Buffer.from('{"a":1}') });
    s.handlers().onMessage({ topic: 'orders', partition: 0, offset: 11, key: 'k2', value: Buffer.from('{"a":2}') });
    expect(s.emit).toHaveBeenCalledTimes(1);
    expect(s.emit).toHaveBeenCalledWith([expect.objectContaining({ offset: 10, value: { a: 1 } })]);
    s.controller.abort();
    await expect(done).resolves.toBeUndefined();
    expect(s.consumer.disconnect).toHaveBeenCalled();
  });

  it('reports a resume gap beyond the cap as dropped', async () => {
    const s = setup([{ partition: 0, low: 0, high: 500 }]);
    const done = new KafkaQueryService(s.adapter as any).subscribe(source, query, 'id', 'u', {
      ...s.context,
      resumeFrom: { '0': 99 },
    });
    await flush();
    expect(s.consumer.assignAndConsume).toHaveBeenCalledWith(
      'orders',
      [{ partition: 0, offset: 400 }],
      expect.any(Object)
    );
    expect(s.reportDropped).toHaveBeenCalledWith(300);
    s.controller.abort();
    await done;
  });

  it('rejects a missing topic without retry', async () => {
    const s = setup([]);
    await expect(
      new KafkaQueryService(s.adapter as any).subscribe(source, query, 'id', 'u', s.context)
    ).rejects.toMatchObject({
      message: 'Topic not found',
      data: { code: 'TOPIC_NOT_FOUND', retryable: false },
    });
    expect(s.consumer.disconnect).toHaveBeenCalled();
  });

  it('rejects a transient consumer error as retryable and resolves when the source ends', async () => {
    const s = setup();
    const failing = new KafkaQueryService(s.adapter as any).subscribe(source, query, 'id', 'u', s.context);
    await flush();
    s.handlers().onError(new Error('Local: Erroneous state'), 'transient');
    await expect(failing).rejects.toMatchObject({ data: { code: 'SOURCE_ERROR', retryable: true } });

    const s2 = setup();
    const ending = new KafkaQueryService(s2.adapter as any).subscribe(source, query, 'id', 'u', s2.context);
    await flush();
    s2.handlers().onEnd();
    await expect(ending).resolves.toBeUndefined();
  });

  it('refuses an advertised broker that fails SSRF checks', async () => {
    const env = process.env;
    process.env = { ...env, TOOLJET_EDITION: 'cloud' };
    const s = setup();
    s.consumer.getBrokerHosts.mockResolvedValue([{ host: '169.254.169.254', port: 9092 }]);
    await expect(
      new KafkaQueryService(s.adapter as any).subscribe(source, query, 'id', 'u', s.context)
    ).rejects.toBeTruthy();
    expect(s.consumer.assignAndConsume).not.toHaveBeenCalled();
    process.env = env;
  });
});

describe('KafkaQueryService.subscribe: ready, broker pre-check and failure kinds', () => {
  const subscribe = (s: ReturnType<typeof setup>, src: any = source) =>
    new KafkaQueryService(s.adapter as any).subscribe(src, query, 'id', 'u', s.context);

  it('signals ready only once partitions are assigned', async () => {
    const s = setup();
    let assigned = false;
    s.consumer.getPartitions.mockImplementation(async () => {
      expect(s.ready).not.toHaveBeenCalled();
      return [{ partition: 0, low: 0, high: 10 }];
    });
    s.consumer.assignAndConsume.mockImplementation(() => {
      expect(s.ready).not.toHaveBeenCalled();
      assigned = true;
    });
    const done = subscribe(s);
    await flush();
    expect(assigned).toBe(true);
    expect(s.ready).toHaveBeenCalledTimes(1);
    s.controller.abort();
    await done;
  });

  it.each(['connectConsumer', 'getPartitions'])('never signals ready when %s fails', async (step) => {
    const s = setup();
    const mock = step === 'connectConsumer' ? s.adapter.connectConsumer : (s.consumer as any)[step];
    mock.mockRejectedValue(new Error('Local: Authentication failure'));
    await expect(subscribe(s)).rejects.toBeTruthy();
    expect(s.ready).not.toHaveBeenCalled();
  });

  it('checks the advertised brokers on a producer, and disconnects it, before creating the consumer', async () => {
    const s = setup();
    const done = subscribe(s);
    await flush();
    const order = (mock: jest.Mock) => mock.mock.invocationCallOrder[0];
    expect(order(s.adapter.connectProducer)).toBeLessThan(order(s.producer.getBrokerHosts));
    expect(order(s.producer.getBrokerHosts)).toBeLessThan(order(s.producer.disconnect));
    expect(order(s.producer.disconnect)).toBeLessThan(order(s.adapter.connectConsumer));
    // The pre-check client has no group.id, so it never looks up a group coordinator.
    expect(s.adapter.connectProducer.mock.calls[0][0]).not.toHaveProperty('group.id');
    s.controller.abort();
    await done;
  });

  it('never creates the consumer when the cluster advertises a blocked broker', async () => {
    const env = process.env;
    process.env = { ...env, TOOLJET_EDITION: 'cloud' };
    try {
      const s = setup();
      s.producer.getBrokerHosts.mockResolvedValue([{ host: '169.254.169.254', port: 9092 }]);
      await expect(subscribe(s)).rejects.toThrow('169.254.169.254');
      expect(s.adapter.connectConsumer).not.toHaveBeenCalled();
      expect(s.producer.disconnect).toHaveBeenCalled();
    } finally {
      process.env = env;
    }
  });

  it('reports a pre-check connect failure as CONNECT_FAILED without retry', async () => {
    const s = setup();
    s.adapter.connectProducer.mockRejectedValue(new Error('broker transport failure'));
    await expect(subscribe(s)).rejects.toMatchObject({ data: { code: 'CONNECT_FAILED', retryable: false } });
    expect(s.adapter.connectConsumer).not.toHaveBeenCalled();
  });

  it('reports refused SASL credentials at connect as AUTHORIZATION_FAILED, not CONNECT_FAILED', async () => {
    const s = setup();
    s.adapter.connectProducer.mockRejectedValue(
      Object.assign(new Error('SASL authentication error: Authentication failed: Invalid username or password'), {
        code: -169,
      })
    );
    await expect(subscribe(s)).rejects.toMatchObject({
      description: 'SASL authentication error: Authentication failed: Invalid username or password',
      data: { code: 'AUTHORIZATION_FAILED', retryable: false },
    });
  });

  it('does not create the consumer when the viewer left during the pre-check', async () => {
    const s = setup();
    s.producer.getBrokerHosts.mockImplementation(async () => {
      s.controller.abort();
      return [{ host: '8.8.8.8', port: 9092 }];
    });
    await expect(subscribe(s)).resolves.toBeUndefined();
    expect(s.adapter.connectConsumer).not.toHaveBeenCalled();
    expect(s.producer.disconnect).toHaveBeenCalled();
  });

  it('refuses an invalid client ID before connecting', async () => {
    const s = setup();
    await expect(subscribe(s, { ...source, kafka_client_id: 'a b' })).rejects.toMatchObject({
      message: expect.stringContaining('Client ID'),
      data: { code: 'CONNECT_FAILED', retryable: false },
    });
    expect(s.adapter.connectProducer).not.toHaveBeenCalled();
  });

  it('refuses an OAuth token URL that points at a blocked address, before connecting', async () => {
    const s = setup();
    const blocked = {
      ...source,
      sasl_mechanism: 'oauthbearer' as const,
      access_token_url: 'http://169.254.169.254/token',
      client_id: 'svc',
      client_secret: 'shh',
    };
    await expect(subscribe(s, blocked)).rejects.toMatchObject({
      message: 'Could not get an OAuth token',
      data: { code: 'AUTHORIZATION_FAILED', retryable: false },
    });
    expect(s.adapter.connectProducer).not.toHaveBeenCalled();
    expect(s.adapter.connectConsumer).not.toHaveBeenCalled();
  });

  it.each([
    ['unauthorized', 'AUTHORIZATION_FAILED', false],
    ['fatal', 'FATAL_ERROR', false],
    ['transient', 'SOURCE_ERROR', true],
  ])('maps a %s consumer failure to %s (retryable %s)', async (kind, code, retryable) => {
    const s = setup();
    const failing = subscribe(s);
    await flush();
    s.handlers().onError(new Error('Broker: Topic authorization failed'), kind as any);
    await expect(failing).rejects.toMatchObject({ data: { code, retryable } });
    expect(s.consumer.disconnect).toHaveBeenCalled();
  });
});

describe('runSubscription: abort and error codes', () => {
  const subscribe = (s: ReturnType<typeof setup>, q: any = query, src: any = source) =>
    new KafkaQueryService(s.adapter as any).subscribe(src, q, 'id', 'u', s.context);

  it('resolves without connecting when the signal is already aborted', async () => {
    const s = setup();
    s.controller.abort();
    await expect(subscribe(s)).resolves.toBeUndefined();
    expect(s.adapter.connectConsumer).not.toHaveBeenCalled();
  });

  it.each(['connectConsumer', 'getBrokerHosts', 'getPartitions'])(
    'resolves when aborted while %s is pending, even if it then fails',
    async (step) => {
      const s = setup();
      const mock = step === 'connectConsumer' ? s.adapter.connectConsumer : (s.consumer as any)[step];
      mock.mockImplementation(async () => {
        s.controller.abort();
        throw new Error('boom');
      });
      await expect(subscribe(s)).resolves.toBeUndefined();
      expect(s.consumer.assignAndConsume).not.toHaveBeenCalled();
      expect(s.consumer.disconnect).toHaveBeenCalledTimes(step === 'connectConsumer' ? 0 : 1);
    }
  );

  it('does not assign when aborted while partitions are being fetched', async () => {
    const s = setup();
    s.consumer.getPartitions.mockImplementation(async () => {
      s.controller.abort();
      return [{ partition: 0, low: 0, high: 10 }];
    });
    await expect(subscribe(s)).resolves.toBeUndefined();
    expect(s.consumer.assignAndConsume).not.toHaveBeenCalled();
    expect(s.consumer.disconnect).toHaveBeenCalled();
  });

  it('ignores messages that arrive while disconnecting', async () => {
    const s = setup();
    const done = subscribe(s);
    await flush();
    s.controller.abort();
    s.handlers().onMessage({ topic: 'orders', partition: 0, offset: 10, value: Buffer.from('1') });
    await done;
    expect(s.emit).not.toHaveBeenCalled();
  });

  it.each(['connectConsumer', 'getBrokerHosts', 'getPartitions'])(
    'reports a %s failure as CONNECT_FAILED without retry',
    async (step) => {
      const s = setup();
      const mock = step === 'connectConsumer' ? s.adapter.connectConsumer : (s.consumer as any)[step];
      mock.mockRejectedValue(new Error('broker transport failure'));
      await expect(subscribe(s)).rejects.toMatchObject({
        message: 'Could not connect to Kafka',
        description: 'broker transport failure',
        data: { code: 'CONNECT_FAILED', retryable: false },
      });
      expect(s.consumer.disconnect).toHaveBeenCalledTimes(step === 'connectConsumer' ? 0 : 1);
    }
  );

  it('reports an invalid broker list as CONNECT_FAILED', async () => {
    const s = setup();
    await expect(subscribe(s, query, { ...source, brokers: 'PLAINTEXT://x:9092' })).rejects.toMatchObject({
      message: expect.stringContaining('Invalid broker'),
      data: { code: 'CONNECT_FAILED', retryable: false },
    });
    expect(s.adapter.connectConsumer).not.toHaveBeenCalled();
  });

  it('reports a synchronous assign failure as a retryable SOURCE_ERROR and disconnects', async () => {
    const s = setup();
    s.consumer.assignAndConsume.mockImplementation(() => {
      throw new Error('Local: Erroneous state');
    });
    await expect(subscribe(s)).rejects.toMatchObject({ data: { code: 'SOURCE_ERROR', retryable: true } });
    expect(s.consumer.disconnect).toHaveBeenCalled();
  });

  it('refuses to stream a non-subscribe operation', async () => {
    const s = setup();
    await expect(subscribe(s, { ...query, operation: 'produce' })).rejects.toMatchObject({
      data: { code: 'NOT_STREAMING', retryable: false },
    });
    expect(s.adapter.connectConsumer).not.toHaveBeenCalled();
  });
});
