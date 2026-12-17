import { AnimatedPngWorker } from '@modules/profile/animated-png-worker';
import { EventEmitter } from 'node:events';
import type { Worker } from 'node:worker_threads';

class TestWorker extends EventEmitter {
  ref = jest.fn();
  unref = jest.fn();
  postMessage = jest.fn();
  terminate = jest.fn(async () => {
    this.emit('exit', 1);
    return 1;
  });
}

const unavailable = { status: 503, code: 'AVATAR_PROCESSING_UNAVAILABLE' };

describe('AnimatedPngWorker', () => {
  afterEach(() => jest.useRealTimers());

  it('times out an APNG job, retires the worker and starts a new one for a later upload', async () => {
    jest.useFakeTimers();
    const timedOut = new TestWorker();
    const replacement = new TestWorker();
    let finishTermination: () => void;
    timedOut.terminate.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishTermination = () => {
            timedOut.emit('exit', 1);
            resolve(1);
          };
        })
    );
    const createWorker = jest
      .fn<Worker, []>()
      .mockReturnValueOnce(timedOut as unknown as Worker)
      .mockReturnValueOnce(replacement as unknown as Worker);
    const worker = new AnimatedPngWorker(createWorker);

    const first = expect(worker.normalize(Buffer.from([1]))).rejects.toMatchObject(unavailable);
    jest.advanceTimersByTime(10_000);
    await first;
    await expect(worker.normalize(Buffer.from([2]))).rejects.toMatchObject(unavailable);
    expect(createWorker).toHaveBeenCalledTimes(1);
    expect(timedOut.terminate).toHaveBeenCalledTimes(1);

    finishTermination();
    await jest.advanceTimersByTimeAsync(0);

    const second = worker.normalize(Buffer.from([2]));
    replacement.emit('message', { kind: 'success', data: Uint8Array.of(3) });
    await expect(second).resolves.toEqual(Buffer.from([3]));
    expect(createWorker).toHaveBeenCalledTimes(2);
    await worker.onModuleDestroy();
  });

  it('unblocks future uploads when a worker exits before replying', async () => {
    const crashed = new TestWorker();
    const replacement = new TestWorker();
    const createWorker = jest
      .fn<Worker, []>()
      .mockReturnValueOnce(crashed as unknown as Worker)
      .mockReturnValueOnce(replacement as unknown as Worker);
    const worker = new AnimatedPngWorker(createWorker);

    const first = expect(worker.normalize(Buffer.from([1]))).rejects.toMatchObject(unavailable);
    crashed.emit('exit', 1);
    await first;

    const second = worker.normalize(Buffer.from([2]));
    replacement.emit('message', { kind: 'success', data: Uint8Array.of(3) });
    await expect(second).resolves.toEqual(Buffer.from([3]));
    await worker.onModuleDestroy();
  });
});
