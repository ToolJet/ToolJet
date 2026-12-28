// server/test/modules/data-queries/unit/streams/sse-pump.spec.ts
/** @group platform */
import { SsePump } from '@modules/data-queries/streams/sse-pump';

const limits = { flushIntervalMs: 250, heartbeatMs: 25_000, maxMessagesPerSecond: 3, maxMessageBytes: 20 };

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
  let pump: SsePump;
  const onExpire = jest.fn();

  beforeEach(() => {
    jest.useFakeTimers();
    now = 0;
    write = jest.fn();
    end = jest.fn();
    onExpire.mockReset();
    pump = new SsePump({ write, end }, limits, () => now);
    pump.open(500, 10_000, onExpire);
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
    pump = new SsePump({ write, end }, { ...limits, flushIntervalMs: 0, heartbeatMs: 0 }, () => now);
    pump.open(500, 0, onExpire);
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

  it('does not start timers or write when opened after close', () => {
    pump = new SsePump({ write, end }, limits, () => now);
    pump.close();
    write.mockClear();
    onExpire.mockReset();
    const timersBefore = jest.getTimerCount();
    pump.open(500, 10_000, onExpire);
    expect(write).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(timersBefore);
  });
});
