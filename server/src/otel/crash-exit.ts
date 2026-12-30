const FLUSH_LIMIT_MS = 3000;

let exiting = false;

/** Logs the error, gives telemetry a moment to flush, then exits like Node does without a handler. */
export const exitAfterCrash = (error: unknown, flush: () => Promise<unknown>): void => {
  console.error('[OTEL] Uncaught non-transport exception:', error);
  if (exiting) return;
  exiting = true;

  const exit = () => process.exit(1);
  setTimeout(exit, FLUSH_LIMIT_MS);
  Promise.resolve().then(flush).then(exit, exit);
};
