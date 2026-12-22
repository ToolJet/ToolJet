// Where a Debugger log came from (`log.source`), so the Debugger can open that place. Sources hold
// ids, never names, so a rename between the log and the click doesn't break the jump.

export type LogSource =
  | { kind: 'component'; componentId: string; fieldPath?: string[] }
  | { kind: 'query'; queryId: string; fieldPath?: string[]; line?: number }
  | { kind: 'event'; eventId: string; ownerId: string }
  | { kind: 'code'; path: string; line?: number; column?: number };

// A query field (`code`, `transformation`) and a 1-based line in it. A line the runtime could not
// work out (`null`, `NaN` from an "unknown" stack frame, 0 or less) is left out.
export const querySource = (queryId: string, field?: string, line?: unknown): LogSource | undefined => {
  if (!queryId) return undefined;
  const source: LogSource = { kind: 'query', queryId };
  if (field) source.fieldPath = ['options', field];
  const lineNumber = Number(line);
  if (field && line !== null && Number.isInteger(lineNumber) && lineNumber > 0) source.line = lineNumber;
  return source;
};

export const componentSource = (componentId: string, section?: string, property?: string): LogSource | undefined =>
  componentId
    ? { kind: 'component', componentId, ...(section && property ? { fieldPath: [section, property] } : {}) }
    : undefined;

// A handler stored in eventsSlice: its row id and the component, query or page it belongs to.
export const eventSource = (event: { id?: string; sourceId?: string } | undefined): LogSource | undefined =>
  event?.id && event?.sourceId ? { kind: 'event', eventId: event.id, ownerId: event.sourceId } : undefined;

const positive = (value: unknown) => (Number.isInteger(value) && (value as number) > 0 ? (value as number) : undefined);

// A place in a Code mode app's own files: a project path (frontend/src/App/Orders.tsx) and its 1-based line and column.
export const codeSource = (path: string, line?: unknown, column?: unknown): LogSource | undefined => {
  if (!path) return undefined;
  const source: LogSource = { kind: 'code', path };
  const lineNumber = positive(line);
  if (lineNumber) {
    source.line = lineNumber;
    const columnNumber = positive(column);
    if (columnNumber) source.column = columnNumber;
  }
  return source;
};
