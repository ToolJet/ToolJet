import { workflowMetrics } from '@modules/workflows/governance-metrics';

/** Why a step's deadline fired: its run's time is up (or its own cap), or the run was terminated. */
export class StepStoppedError extends Error {
  constructor(
    readonly reason: 'timeout' | 'terminated',
    message: string,
    /** The run's own limit ran out, not just this step's cap. */
    readonly runTimedOut = false
  ) {
    super(message);
    this.name = 'StepStoppedError';
  }
}

export interface StepDeadline {
  /** Fires with a StepStoppedError as its reason. Hand it to whatever the step waits on. */
  readonly signal: AbortSignal;
  readonly remainingMs: number;
  /** Stops the timer and the termination poll; call when the step ends. */
  dispose(): void;
}

export interface StepDeadlineOptions {
  runRemainingMs: number;
  /** A shorter cap for every step (WORKFLOW_NODE_TIMEOUT_MS); 0 or less = none. */
  stepTimeoutMs?: number;
  /** Polled while the step runs, so terminating the run stops the step too. */
  isTerminated?: () => Promise<boolean>;
  pollMs?: number;
}

// Run's time left, or the step cap if shorter; also fires on termination.
export function startStepDeadline(options: StepDeadlineOptions): StepDeadline {
  const { runRemainingMs, stepTimeoutMs = 0, isTerminated, pollMs = 1000 } = options;
  const capped = stepTimeoutMs > 0 && stepTimeoutMs < runRemainingMs;
  const remainingMs = Math.max(0, capped ? stepTimeoutMs : runRemainingMs);
  const controller = new AbortController();
  const stop = (error: StepStoppedError) => {
    if (!controller.signal.aborted) {
      workflowMetrics.stepStopped(error.reason);
      controller.abort(error);
    }
    dispose();
  };

  const timer = setTimeout(
    () =>
      stop(
        new StepStoppedError(
          'timeout',
          capped
            ? `Step stopped after ${stepTimeoutMs} ms (WORKFLOW_NODE_TIMEOUT_MS)`
            : "Step stopped: the run's time limit was reached",
          !capped
        )
      ),
    remainingMs
  );
  timer.unref?.();

  let polling = false;
  const poll = isTerminated
    ? setInterval(() => {
        if (polling) return;
        polling = true;
        isTerminated()
          .then(
            (terminated) =>
              terminated && stop(new StepStoppedError('terminated', 'Step stopped: the run was terminated'))
          )
          .catch(() => undefined) // A failed check is not a termination
          .finally(() => (polling = false));
      }, pollMs)
    : null;
  poll?.unref?.();

  function dispose() {
    clearTimeout(timer);
    if (poll) clearInterval(poll);
  }

  return { signal: controller.signal, remainingMs, dispose };
}
