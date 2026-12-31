import { CONSOLE_METHODS, consoleLevel, evalLineOf, formatConsoleArgs } from './consoleValues';
import type { ConsoleMethod } from './consoleValues';
import { querySource } from './logSource';
import { stepRef } from './trace';
import type { TraceStepContext } from './trace';

/*
  The `console` RunJS code and JavaScript transformations get in the editor: every call still goes to the browser's
  console, and log, info, debug, warn and error also become a Debugger entry naming the query and line. One run writes
  at most MAX_CONSOLE_LOGS entries (a loop that logs would bury everything else), then one entry saying the rest are in
  the browser console.
*/

export const MAX_CONSOLE_LOGS = 100;

type DebuggerLog = (entry: Record<string, unknown>) => void;

interface QueryConsoleOptions {
  query: { id?: string; name?: string } | undefined;
  /** The query field the code is in. */
  field: 'code' | 'transformation';
  log: DebuggerLog;
  target?: Console;
  /**
   * Told of each call that becomes an entry, with its method, text and place: a trace lists it as a step, and the step
   * it returns is named on the entry.
   */
  onLog?: (call: {
    method: ConsoleMethod;
    text: string;
    source: ReturnType<typeof querySource>;
  }) => TraceStepContext | null | undefined | void;
}

export const createQueryConsole = ({ query, field, log, target = console, onLog }: QueryConsoleOptions): Console => {
  const name = `${query?.name ?? 'Query'}${field === 'transformation' ? ', transformation' : ''}`;
  const wrapped: Record<string, unknown> = {};
  // The rest of the console (table, group, time…) as it is.
  for (const key of Object.keys(target) as (keyof Console)[]) {
    const value = target[key];
    wrapped[key] = typeof value === 'function' ? (...args: unknown[]) => (value as any).apply(target, args) : value;
  }

  let written = 0;
  const write = (entry: Record<string, unknown>) => {
    try {
      log({
        type: 'Custom Log',
        kind: 'console',
        errorTarget: 'Console log',
        options: {},
        strace: 'app_level',
        ...entry,
      });
    } catch {
      /* a Debugger that can't take the entry never breaks the app's code */
    }
  };

  for (const method of CONSOLE_METHODS) {
    const original = target[method];
    wrapped[method] = (...args: unknown[]) => {
      original.apply(target, args);
      written++;
      if (written > MAX_CONSOLE_LOGS + 1) return;
      if (written === MAX_CONSOLE_LOGS + 1) {
        write({
          logLevel: 'warning',
          key: name,
          description: `${name} logged more than ${MAX_CONSOLE_LOGS} times in one run. The rest are in the browser console.`,
          error: {},
          source: querySource(query?.id as string, field),
        });
        return;
      }
      const line = evalLineOf(new Error().stack);
      const { text, values } = formatConsoleArgs(args);
      const source = querySource(query?.id as string, field, line);
      let step: TraceStepContext | undefined;
      try {
        step = stepRef(onLog?.({ method: method as ConsoleMethod, text, source }) || undefined);
      } catch {
        /* a trace that can't take the step never breaks the app's code */
      }
      write({
        logLevel: consoleLevel(method as ConsoleMethod),
        key: line ? `${name}, line ${line}` : name,
        description: text,
        error: values ? { values } : {},
        source,
        ...(step ? { traceStep: step } : {}),
      });
    };
  }
  return wrapped as unknown as Console;
};
