/** @group platform */
import { SsePump } from '@modules/data-queries/streams/sse-pump';

const limits = {
  flushIntervalMs: 250,
  heartbeatMs: 25_000,
  maxMessagesPerSecond: 3,
  maxMessageBytes: 20,
  maxWriteBufferBytes: 1000,
};

function frames(write: jest.Mock): Array<{ event: string; data: any }> {
  return write.mock.calls
    .map(([c]) => c as string)
    .filter((c) => c.startsWith('event:'))
    .map((c) => {
      const [, event] = /^event: (\w+)/.exec(c);
      const [, data] = /data: (.*)\n\n$/s.exec(c);
      return { event, data: JSON.parse(data) };
    });
}

describe('SsePump', () => {
  let now = 0;
  let write: jest.Mock;
  let end: jest.Mock;
  let writer: { write: jest.Mock; end: jest.Mock; writableLength: number };
  let pump: SsePump;
  const onExpire = jest.fn();

  beforeEach(() => {
    jest.useFakeTimers();
    now = 0;
    write = jest.fn();
    end = jest.fn();
    writer = { write, end, writableLength: 0 };
    onExpire.mockReset();
    pump = new SsePump(writer, limits, () => now);
    pump.start(10_000, onExpire);
    pump.sendOpen(500);
  });
  afterEach(() => jest.useRealTimers());

  it('sends open first, then batches pushes into one messages frame per flush interval', () => {
    pump.push([{ value: 1 }]);
    pump.push([{ value: 2 }]);
    expect(frames(write)).toEqual([{ event: 'open', data: { maxBufferSize: 500 } }]);
    jest.advanceTimersByTime(250);
    expect(frames(write)[1]).toEqual({
      event: 'messages',
      data: { messages: [{ value: 1 }, { value: 2 }], dropped: 0 },
    });
  });

  it('drops past the per-second rate and reports the count, then admits again next second', () => {
    pump.push([{ value: 1 }, { value: 2 }, { value: 3 }, { value: 4 }, { value: 5 }]);
    jest.advanceTimersByTime(250);
    expect(frames(write)[1].data).toEqual({ messages: [{ value: 1 }, { value: 2 }, { value: 3 }], dropped: 2 });
    now = 1000;
    pump.push([{ value: 6 }]);
    jest.advanceTimersByTime(250);
    expect(frames(write)[2].data).toEqual({ messages: [{ value: 6 }], dropped: 0 });
  });

  it('truncates values over maxMessageBytes', () => {
    pump.push([{ key: 'k', value: 'x'.repeat(50) }]);
    jest.advanceTimersByTime(250);
    expect(frames(write)[1].data.messages[0]).toEqual({ key: 'k', value: null, truncated: true, size: 52 });
  });

  it('writes a heartbeat comment and calls onExpire at the max duration', () => {
    jest.advanceTimersByTime(25_000);
    expect(write).toHaveBeenCalledWith(': heartbeat\n\n');
    jest.advanceTimersByTime(10_000);
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it('end flushes pending messages, sends end, stops timers and ends the response once', () => {
    pump.push([{ value: 1 }]);
    pump.end('server_shutdown');
    pump.end('server_shutdown');
    const f = frames(write);
    expect(f.slice(1)).toEqual([
      { event: 'messages', data: { messages: [{ value: 1 }], dropped: 0 } },
      { event: 'end', data: { reason: 'server_shutdown' } },
    ]);
    expect(end).toHaveBeenCalledTimes(1);
    write.mockClear();
    jest.advanceTimersByTime(60_000);
    expect(write).not.toHaveBeenCalled();
  });

  it("error carries the plugin's description of the failure when there is one", () => {
    pump.error('AUTHORIZATION_FAILED', 'Could not get an OAuth token', false, 'Response code 401 (Unauthorized)');
    expect(frames(write)[1]).toEqual({
      event: 'error',
      data: {
        code: 'AUTHORIZATION_FAILED',
        message: 'Could not get an OAuth token',
        description: 'Response code 401 (Unauthorized)',
        retryable: false,
      },
    });
  });

  it('error sends an error frame and closes', () => {
    pump.error('SOURCE_ERROR', 'broker down', true);
    expect(frames(write)[1]).toEqual({
      event: 'error',
      data: { code: 'SOURCE_ERROR', message: 'broker down', retryable: true },
    });
    expect(pump.isClosed).toBe(true);
  });

  it('floors zero intervals and duration so an env value of 0 cannot create busy timers', () => {
    pump.close();
    write.mockClear();
    onExpire.mockReset();
    pump = new SsePump(writer, { ...limits, flushIntervalMs: 0, heartbeatMs: 0 }, () => now);
    pump.start(0, onExpire);
    pump.sendOpen(500);
    pump.push([{ value: 1 }]);
    jest.advanceTimersByTime(9);
    expect(frames(write)).toHaveLength(1);
    jest.advanceTimersByTime(1);
    expect(frames(write)[1].event).toBe('messages');
    jest.advanceTimersByTime(989);
    expect(write).not.toHaveBeenCalledWith(': heartbeat\n\n');
    expect(onExpire).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(write).toHaveBeenCalledWith(': heartbeat\n\n');
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it('does not start timers or write when started or opened after close', () => {
    pump = new SsePump(writer, limits, () => now);
    pump.close();
    write.mockClear();
    onExpire.mockReset();
    const timersBefore = jest.getTimerCount();
    pump.start(10_000, onExpire);
    pump.sendOpen(500);
    expect(write).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(timersBefore);
  });

  describe('before the source is ready', () => {
    beforeEach(() => {
      pump.close();
      write.mockClear();
      end.mockClear();
      onExpire.mockReset();
      pump = new SsePump(writer, limits, () => now);
      pump.start(10_000, onExpire);
    });

    it('sends no open frame, but keeps the connection alive and enforces the max duration', () => {
      jest.advanceTimersByTime(25_000);
      expect(frames(write)).toEqual([]);
      expect(write).toHaveBeenCalledWith(': heartbeat\n\n');
      expect(onExpire).toHaveBeenCalledTimes(1);
    });

    it('holds pushed messages until open, then sends open once followed by them', () => {
      pump.push([{ value: 1 }]);
      jest.advanceTimersByTime(500);
      expect(frames(write)).toEqual([]);
      pump.sendOpen(500);
      pump.sendOpen(500);
      jest.advanceTimersByTime(250);
      expect(frames(write)).toEqual([
        { event: 'open', data: { maxBufferSize: 500 } },
        { event: 'messages', data: { messages: [{ value: 1 }], dropped: 0 } },
      ]);
    });

    it('can still fail or end without ever sending open', () => {
      pump.error('CONNECT_FAILED', 'Could not connect to Kafka', false);
      expect(frames(write)).toEqual([
        { event: 'error', data: { code: 'CONNECT_FAILED', message: 'Could not connect to Kafka', retryable: false } },
      ]);
      expect(end).toHaveBeenCalledTimes(1);
    });
  });

  it('clamps timer delays to the largest one Node accepts, so a huge duration does not fire at once', () => {
    pump.close();
    const setTimeoutSpy = jest.spyOn(global, 'setTimeout');
    const setIntervalSpy = jest.spyOn(global, 'setInterval');
    pump = new SsePump(writer, { ...limits, flushIntervalMs: 5_000_000_000, heartbeatMs: 5_000_000_000 }, () => now);
    pump.start(5_000_000_000, onExpire);
    const delays = [...setTimeoutSpy.mock.calls, ...setIntervalSpy.mock.calls].map((c) => c[1]);
    expect(delays).toHaveLength(3);
    for (const delay of delays) expect(delay).toBeLessThanOrEqual(2_147_483_647);
    jest.advanceTimersByTime(60_000);
    expect(onExpire).not.toHaveBeenCalled();
    setTimeoutSpy.mockRestore();
    setIntervalSpy.mockRestore();
  });

  describe('backpressure', () => {
    it('drops a batch and counts it while the response buffer is over the limit, then reports the count', () => {
      pump.push([{ value: 1 }, { value: 2 }]);
      writer.writableLength = 1001;
      jest.advanceTimersByTime(250);
      expect(frames(write)).toHaveLength(1); // only open
      writer.writableLength = 0;
      now = 1000;
      pump.push([{ value: 3 }]);
      jest.advanceTimersByTime(250);
      expect(frames(write)[1]).toEqual({ event: 'messages', data: { messages: [{ value: 3 }], dropped: 2 } });
    });

    it('still sends at exactly the limit', () => {
      pump.push([{ value: 1 }]);
      writer.writableLength = 1000;
      jest.advanceTimersByTime(250);
      expect(frames(write)[1].data).toEqual({ messages: [{ value: 1 }], dropped: 0 });
    });
  });
});
