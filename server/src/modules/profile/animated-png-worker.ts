import { Logger, OnModuleDestroy } from '@nestjs/common';
import { extname, join } from 'node:path';
import { Worker } from 'node:worker_threads';
import type { AnimatedPngResult } from './animated-png.worker';
import { AvatarUploadError } from './avatar-upload-error';

const ANIMATED_PNG_TIMEOUT_MS = 10_000;

interface AvatarJob {
  resolve: (data: Buffer) => void;
  reject: (error: AvatarUploadError) => void;
  timer: ReturnType<typeof setTimeout>;
  startedAt: number;
}

function startWorker(): Worker {
  const extension = extname(__filename);
  const path = join(__dirname, `animated-png.worker${extension}`);
  // Jest runs source TypeScript. The server build runs the adjacent JavaScript worker.
  if (extension === '.ts') {
    return new Worker(path, {
      execArgv: ['--require', require.resolve('ts-node/register/transpile-only')],
      env: { ...process.env, TS_NODE_PROJECT: join(__dirname, '../../../tsconfig.json') },
    });
  }

  return new Worker(path, { execArgv: [] });
}

export class AnimatedPngWorker implements OnModuleDestroy {
  private readonly logger = new Logger(AnimatedPngWorker.name);
  private worker?: Worker;
  private job?: AvatarJob;
  private retiring = false;
  private retirement?: Promise<void>;

  constructor(private readonly createWorker = startWorker) {}

  async normalize(data: Buffer): Promise<Buffer> {
    if (this.job || this.retiring || this.retirement) throw new AvatarUploadError('AVATAR_PROCESSING_UNAVAILABLE');

    let worker: Worker;
    try {
      worker = this.worker ?? this.initializeWorker();
    } catch {
      this.logger.warn('Avatar worker could not start');
      throw new AvatarUploadError('AVATAR_PROCESSING_UNAVAILABLE');
    }

    return new Promise((resolve, reject) => {
      worker.ref();
      const timer = setTimeout(() => {
        this.failJob('timeout');
        void this.retireWorker();
      }, ANIMATED_PNG_TIMEOUT_MS);
      this.job = { resolve, reject, timer, startedAt: performance.now() };

      try {
        const input = Uint8Array.from(data);
        worker.postMessage(input, [input.buffer]);
      } catch {
        this.failJob('dispatch error');
        void this.retireWorker();
      }
    });
  }

  async onModuleDestroy(): Promise<void> {
    this.failJob('shutdown');
    await this.retireWorker();
  }

  private initializeWorker(): Worker {
    const worker = this.createWorker();
    this.worker = worker;

    worker.on('message', (result: AnimatedPngResult) => {
      if (this.worker !== worker || this.retiring) return;
      const job = this.takeJob();
      worker.unref();
      if (!job) return;

      if (result.kind === 'success') {
        this.logger.debug(`Avatar processing completed in ${Math.round(performance.now() - job.startedAt)} ms`);
        job.resolve(Buffer.from(result.data));
      } else {
        job.reject(new AvatarUploadError(result.code));
      }
    });
    worker.once('error', () => {
      if (this.worker !== worker) return;
      this.failJob('worker error');
      void this.retireWorker();
    });
    worker.once('exit', () => {
      if (this.worker !== worker) return;
      this.worker = undefined;
      this.retiring = false;
      this.failJob('worker exit');
    });
    return worker;
  }

  private takeJob(): AvatarJob | undefined {
    const job = this.job;
    this.job = undefined;
    if (job) clearTimeout(job.timer);
    return job;
  }

  private failJob(reason: string): void {
    const job = this.takeJob();
    if (!job) return;
    this.logger.warn(`Avatar processing stopped after ${Math.round(performance.now() - job.startedAt)} ms (${reason})`);
    job.reject(new AvatarUploadError('AVATAR_PROCESSING_UNAVAILABLE'));
  }

  private async retireWorker(): Promise<void> {
    if (this.retirement) return this.retirement;
    if (!this.worker) return;

    this.retiring = true;
    this.retirement = this.worker
      .terminate()
      .then(() => undefined)
      .catch(() => this.logger.warn('Avatar worker termination failed'))
      .finally(() => {
        this.retirement = undefined;
      });
    await this.retirement;
  }
}

export const animatedPngWorker = new AnimatedPngWorker();
