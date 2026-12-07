import { resolveWorkflowLimits } from '@modules/workflows/limits/workflow-limits';
import { HttpException, HttpStatus } from '@nestjs/common';

// In memory: a stream's connection lives on the pod serving it.
export class StreamLimiter {
  private readonly open = new Map<string, number>();
  private total = 0;

  constructor(
    private readonly maxPerRun: number,
    private readonly maxPerPod: number
  ) {}

  /** Counts a new stream of run `runId`; returns its release, or throws 429 past a limit. */
  admit(runId: string): () => void {
    const count = this.open.get(runId) ?? 0;
    if (count >= this.maxPerRun) {
      throw tooManyStreams('Too many open streams for this workflow run (WORKFLOW_LIMIT_STREAMS_PER_RUN)');
    }
    if (this.total >= this.maxPerPod) {
      throw tooManyStreams('Too many open workflow run streams. Try again shortly.');
    }
    this.open.set(runId, count + 1);
    this.total++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.total--;
      const left = (this.open.get(runId) ?? 1) - 1;
      if (left > 0) this.open.set(runId, left);
      else this.open.delete(runId);
    };
  }
}

function tooManyStreams(message: string): HttpException {
  return new HttpException(message, HttpStatus.TOO_MANY_REQUESTS);
}

let podStreamLimiter: StreamLimiter | undefined;

export function streamLimiter(): StreamLimiter {
  const { streamsPerRun, streamsPerPod } = resolveWorkflowLimits(process.env).concurrency;
  return (podStreamLimiter ??= new StreamLimiter(streamsPerRun, streamsPerPod));
}
