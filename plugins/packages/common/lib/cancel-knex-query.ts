// Cancels only this query's connection: pooled connections are shared.

interface KnexLike {
  client?: {
    canCancelQuery?: boolean;
    cancelQuery?: (connection: unknown) => Promise<unknown>;
    pool?: { used?: Array<{ resource?: { __knexUid?: string } }> };
  };
}

interface EmittingQuery<T> extends PromiseLike<T> {
  on?: (event: 'query', listener: (data: { __knexUid?: string }) => void) => unknown;
}

/** A `pg` Client: `new Client(params).cancel(busy, query)` sends a protocol CancelRequest. */
interface PgClientLike {
  processID: number;
  secretKey: number;
  activeQuery: unknown;
  connectionParameters: unknown;
  constructor: new (config: unknown) => {
    connection: { on: (event: 'error', listener: (error: Error) => void) => unknown };
    cancel: (client: PgClientLike, query: unknown) => void;
  };
}

const isPgClient = (connection: unknown): connection is PgClientLike =>
  typeof (connection as PgClientLike)?.processID === 'number' && 'secretKey' in (connection as object);

const warnCancelFailed = (error: unknown) =>
  console.warn(`Could not cancel the query on the database: ${(error as Error)?.message ?? error}`);

export async function cancelOnSignal(knex: KnexLike, connection: unknown): Promise<void> {
  try {
    if (isPgClient(connection)) {
      // knex's pg cancel logs in a new session, which a database at max_connections refuses
      const canceller = new connection.constructor(connection.connectionParameters);
      canceller.connection.on('error', warnCancelFailed);
      canceller.cancel(connection, connection.activeQuery);
    } else if (knex?.client?.canCancelQuery && knex.client.cancelQuery) {
      // knex's base client has cancelQuery and throws when the dialect can't cancel (MSSQL)
      await knex.client.cancelQuery(connection);
    } else if (typeof (connection as { cancel?: () => void })?.cancel === 'function') {
      (connection as { cancel: () => void }).cancel(); // tedious (MSSQL)
    }
  } catch (error) {
    warnCancelFailed(error);
  }
}

export async function cancelKnexQueryOnAbort<T>(
  knex: KnexLike,
  query: EmittingQuery<T>,
  signal?: AbortSignal
): Promise<T> {
  if (!signal || typeof query.on !== 'function') return query;
  let connectionUid: string | undefined;
  const cancel = () => {
    const connection = knex?.client?.pool?.used?.find((used) => used?.resource?.__knexUid === connectionUid)?.resource;
    if (connection) void cancelOnSignal(knex, connection);
  };
  query.on('query', (data) => {
    connectionUid = data?.__knexUid;
    // Fired before the query reached its connection: cancel as soon as it does
    if (signal.aborted) cancel();
  });
  signal.addEventListener('abort', cancel, { once: true });
  try {
    return await query;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
