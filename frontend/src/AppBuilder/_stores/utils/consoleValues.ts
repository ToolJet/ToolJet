/*
  What app code writes with `console`, as a Debugger entry: the text the browser console would print, and the objects
  it printed as plain data the Debugger can expand. Values are cut to a size a store entry (or a message from a Code
  mode frame) can hold. No imports: Code mode's frame runtime, built on its own, uses this file too.
*/

export type ConsoleMethod = 'log' | 'info' | 'debug' | 'warn' | 'error';
export type ConsoleLevel = 'info' | 'warning' | 'error';

export const CONSOLE_METHODS: ConsoleMethod[] = ['log', 'info', 'debug', 'warn', 'error'];

export const consoleLevel = (method: ConsoleMethod): ConsoleLevel =>
  method === 'warn' ? 'warning' : method === 'error' ? 'error' : 'info';

const MAX_TEXT = 2000;
const MAX_STRING = 1000;
const MAX_ITEMS = 100;
const MAX_DEPTH = 4;

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

/** A value as plain JSON data: cut at a depth and a length, with what JSON can't hold named instead. */
export const toPlain = (value: unknown, depth = 0, seen: WeakSet<object> = new WeakSet()): unknown => {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return cut(value, MAX_STRING);
  if (value === undefined) return 'undefined';
  if (typeof value === 'bigint') return `${value}n`;
  if (typeof value === 'symbol') return value.toString();
  if (typeof value === 'function') return `[Function${value.name ? ` ${value.name}` : ''}]`;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString();
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  const object = value as object;
  if (seen.has(object)) return '[Circular]';
  if (depth >= MAX_DEPTH) return Array.isArray(object) ? '[Array]' : '[Object]';
  seen.add(object);
  try {
    if (Array.isArray(object)) {
      const items = object.slice(0, MAX_ITEMS).map((item) => toPlain(item, depth + 1, seen));
      if (object.length > MAX_ITEMS) items.push(`… ${object.length - MAX_ITEMS} more`);
      return items;
    }
    const keys = Object.keys(object);
    const plain: Record<string, unknown> = {};
    for (const key of keys.slice(0, MAX_ITEMS))
      plain[key] = toPlain((object as Record<string, unknown>)[key], depth + 1, seen);
    if (keys.length > MAX_ITEMS) plain['…'] = `${keys.length - MAX_ITEMS} more`;
    return plain;
  } catch {
    return '[Object]';
  } finally {
    seen.delete(object);
  }
};

const isObject = (value: unknown) => typeof value === 'object' && value !== null && !(value instanceof Date);

const textOf = (value: unknown) => {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  const plain = toPlain(value);
  return typeof plain === 'string' ? plain : JSON.stringify(plain);
};

/** The text a console call prints, and the objects in it (only when it printed one) for expanding. */
export const formatConsoleArgs = (args: unknown[]): { text: string; values?: unknown[] } => {
  const text = cut(args.map(textOf).join(' '), MAX_TEXT);
  return args.some((arg) => isObject(arg) && !(arg instanceof Error))
    ? { text, values: args.map((arg) => toPlain(arg)) }
    : { text };
};

// A frame in code run through `new Function` / AsyncFunction: Chrome "<anonymous>:5:9", Firefox "> Function:5:9".
const EVAL_FRAME = /(?:<anonymous>|> (?:Function|eval)):(\d+):\d+/;

/**
 * The line, in the code the builder wrote, of the first frame of a stack that runs in code built with `new Function`.
 * The function's own header takes `offset` lines before the code.
 */
export const evalLineOf = (stack: string | undefined, offset = 2): number | undefined => {
  for (const line of (stack ?? '').split('\n')) {
    const match = EVAL_FRAME.exec(line);
    if (match) {
      const number = Number(match[1]) - offset;
      return number > 0 ? number : undefined;
    }
  }
  return undefined;
};
