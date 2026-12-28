import { App } from './app.type';
import { User } from './user.type';

/** One message a streaming query sends to the app. The plugin decides its fields. */
export type StreamMessage = Record<string, unknown>;

export interface SubscribeContext {
  user?: User;
  app?: App;
  /** Aborted when the viewer disconnects, a limit or the max duration is hit, or the server shuts down. */
  signal: AbortSignal;
  limits: { maxInitialMessages: number };
  /** Last offset the client saw, per partition (Kafka) or equivalent position, sent on reconnect. */
  resumeFrom?: Record<string, number>;
  emit(messages: StreamMessage[]): void;
  /** Messages the source skipped (e.g. a resume gap longer than maxInitialMessages). */
  reportDropped(count: number): void;
}

export function isStreamingService(service: unknown): boolean {
  return typeof (service as { subscribe?: unknown } | undefined)?.subscribe === 'function';
}
