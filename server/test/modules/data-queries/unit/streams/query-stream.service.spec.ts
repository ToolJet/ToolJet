/** @group platform */
import { EventEmitter } from 'events';
import { Logger, UnauthorizedException } from '@nestjs/common';
import { QueryStreamService } from '@modules/data-queries/streams/query-stream.service';
import { readQueryStreamLimits } from '@modules/data-queries/streams/limits';
import { AUDIT_LOGS_REQUEST_CONTEXT_KEY } from '@modules/app/constants';

function fakeRes() {
  const res: any = new EventEmitter();
  res.chunks = [] as string[];
  res.status = jest.fn().mockReturnValue(res);
  res.setHeader = jest.fn();
  res.flushHeaders = jest.fn();
  res.write = jest.fn((c: string) => res.chunks.push(c));
  res.writableLength = 0;
  res.flush = jest.fn();
  res.end = jest.fn();
  res.json = jest.fn();
  res.locals = {};
  return res;
}
// request-ip reads the client address from headers / the socket, not from req.ip.
const fakeReq = (ip = '10.0.0.1') =>
  Object.assign(new EventEmitter(), { ip: '127.0.0.1', headers: { 'x-forwarded-for': ip } }) as any;
const events = (res: any) =>
  res.chunks.filter((c: string) => c.startsWith('event:')).map((c: string) => /^event: (\w+)/.exec(c)[1]);
const frames = (res: any, event: string) =>
  res.chunks
    .filter((c: string) => c.startsWith(`event: ${event}\n`))
    .map((c: string) => JSON.parse(/\ndata: (.*)\n/.exec(c)[1]));
const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

function setup(env: Record<string, string> = {}, subscribe?: jest.Mock) {
  const limits = readQueryStreamLimits((k) => ({ QUERY_STREAM_FLUSH_INTERVAL_MS: '10', ...env })[k]);
  const plugin = {
    run: jest.fn(),
    subscribe:
      subscribe ??
      jest.fn(async (_s, _q, _id, _u, ctx) => {
        ctx.emit([{ value: 1 }]);
        await new Promise<void>((resolve) => ctx.signal.addEventListener('abort', () => resolve()));
      }),
  };
  const util = {
    assertQueryAccess: jest.fn().mockResolvedValue(undefined),
    resolveQueryExecution: jest.fn().mockResolvedValue({
      dataSource: { id: 'ds-1' },
      dataSourceOptions: { environmentId: 'env-1', updatedAt: 'u' },
      sourceOptions: {},
      parsedQueryOptions: { buffer_size: '50' },
      service: plugin,
    }),
  };
  const dataQueriesService = { applyAuthoredRunOptions: jest.fn().mockResolvedValue(undefined) };
  const repository = { getOneById: jest.fn().mockResolvedValue({ id: 'q-1', options: {} }) };
  const service = new QueryStreamService(limits, util as any, dataQueriesService as any, repository as any);
  return { service, plugin, util, dataQueriesService, repository };
}

const params = (res: any, req: any, extra = {}) => ({
  user: { id: 'u-1', organizationId: 'org-1' } as any,
  app: { id: 'app-1', organizationId: 'org-1' } as any,
  dataQueryId: 'q-1',
  body: { resolvedOptions: { a: 1 } } as any,
  mode: 'view',
  req,
  res,
  ...extra,
});

describe('QueryStreamService', () => {
  it('opens an SSE response, passes resolved options and limits to subscribe, and frees the slot on disconnect', async () => {
    const { service, plugin, util } = setup();
    const res = fakeRes();
    const req = fakeReq();
    const done = service.stream(params(res, req));
    await tick(30);

    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/event-stream');
    expect(res.setHeader).toHaveBeenCalledWith('X-Accel-Buffering', 'no');
    expect(util.resolveQueryExecution).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: 'q-1' }),
      { a: 1 },
      undefined,
      expect.anything()
    );
    expect(plugin.subscribe.mock.calls[0][2]).toBe('ds-1-env-1');
    expect(plugin.subscribe.mock.calls[0][4].limits).toEqual({ maxInitialMessages: 100 });
    expect(events(res)).toEqual(['open', 'messages']);
    expect(res.chunks[0]).toContain('"maxBufferSize":50');
    expect(service.openCount).toBe(1);

    res.emit('close');
    await done;
    expect(service.openCount).toBe(0);
    expect(res.end).toHaveBeenCalled();
  });

  it('flushes the response after every write so compression does not buffer frames', async () => {
    const { service } = setup();
    const res = fakeRes();
    const done = service.stream(params(res, fakeReq()));
    await tick(30);
    expect(res.write).toHaveBeenCalledTimes(2);
    expect(res.flush).toHaveBeenCalledTimes(2);
    res.emit('close');
    await done;
  });

  it('sends a messages frame carrying the count the plugin reports as dropped', async () => {
    const { service } = setup(
      {},
      jest.fn(async (_s, _q, _id, _u, ctx) => {
        ctx.reportDropped(7);
        await new Promise<void>((resolve) => ctx.signal.addEventListener('abort', () => resolve()));
      })
    );
    const res = fakeRes();
    const done = service.stream(params(res, fakeReq()));
    await tick(30);
    expect(frames(res, 'messages')).toEqual([{ messages: [], dropped: 7 }]);
    res.emit('close');
    await done;
  });

  it('refuses with 403 when streaming is off, before touching the query', async () => {
    const { service, repository } = setup({ QUERY_STREAM_ENABLED: 'false' });
    await expect(service.stream(params(fakeRes(), fakeReq()))).rejects.toMatchObject({ status: 403 });
    expect(repository.getOneById).not.toHaveBeenCalled();
  });

  it('refuses with 403 when the query-access hook denies', async () => {
    const { service, util } = setup();
    util.assertQueryAccess.mockRejectedValue(
      Object.assign(new Error('Query could not be completed'), { data: { type: 'tj-401' } })
    );
    await expect(service.stream(params(fakeRes(), fakeReq()))).rejects.toMatchObject({ status: 403 });
  });

  it("keeps the access check's reason in the 403", async () => {
    const { service, util } = setup();
    const reason = 'You do not have permission to run queries on this data source';
    util.assertQueryAccess.mockRejectedValue(
      Object.assign(new Error('Query could not be completed'), {
        data: { type: 'tj-403', responseObject: { statusCode: 403, responseBody: reason } },
      })
    );
    await expect(service.stream(params(fakeRes(), fakeReq()))).rejects.toMatchObject({ status: 403, message: reason });
  });

  it('refuses with 403, never 401, when resolution throws Unauthorized', async () => {
    const { service, util } = setup();
    util.resolveQueryExecution.mockRejectedValue(new UnauthorizedException());
    await expect(service.stream(params(fakeRes(), fakeReq()))).rejects.toMatchObject({ status: 403 });
  });

  it('refuses with 400 when resolution fails with a plain error', async () => {
    const { service, util } = setup();
    util.resolveQueryExecution.mockRejectedValue(new Error('Sample data source is disabled'));
    await expect(service.stream(params(fakeRes(), fakeReq()))).rejects.toMatchObject({
      status: 400,
      message: 'Sample data source is disabled',
    });
  });

  it('refuses with 400 when the plugin cannot stream', async () => {
    const { service, util } = setup();
    util.resolveQueryExecution.mockResolvedValue({
      dataSource: { id: 'd' },
      dataSourceOptions: {},
      sourceOptions: {},
      parsedQueryOptions: {},
      service: { run: jest.fn() },
    });
    await expect(service.stream(params(fakeRes(), fakeReq()))).rejects.toMatchObject({ status: 400 });
  });

  it('refuses with 400 for a public app whose data source requires per-user auth, before taking a slot', async () => {
    const { service, util, plugin } = setup();
    util.resolveQueryExecution.mockResolvedValue({
      dataSource: { id: 'ds-1' },
      dataSourceOptions: { environmentId: 'env-1', updatedAt: 'u' },
      sourceOptions: { multiple_auth_enabled: true },
      parsedQueryOptions: {},
      effectiveIsPublic: true,
      service: plugin,
    });
    await expect(service.stream(params(fakeRes(), fakeReq(), { user: undefined }))).rejects.toMatchObject({
      status: 400,
      message: 'Authentication required for all users should be turned off since the app is public',
    });
    expect(plugin.subscribe).not.toHaveBeenCalled();
    expect(service.openCount).toBe(0);
  });

  it('frees the slot and never subscribes when the client left before the close listener was attached', async () => {
    const { service, plugin } = setup({ QUERY_STREAM_MAX_PER_USER: '1' });
    const gone = fakeRes();
    gone.destroyed = true;
    await service.stream(params(gone, fakeReq()));
    expect(plugin.subscribe).not.toHaveBeenCalled();
    expect(service.openCount).toBe(0);

    const req = Object.assign(fakeReq(), { socket: { destroyed: true } });
    await service.stream(params(fakeRes(), req));
    expect(plugin.subscribe).not.toHaveBeenCalled();
    expect(service.openCount).toBe(0);

    // The per-user slot was released both times: a live stream is still admitted.
    const res = fakeRes();
    const done = service.stream(params(res, fakeReq()));
    await tick(5);
    expect(service.openCount).toBe(1);
    res.emit('close');
    await done;
  });

  it('frees the slot when writing the SSE headers throws', async () => {
    const { service, plugin } = setup({ QUERY_STREAM_MAX_PER_USER: '1' });
    const res = fakeRes();
    res.flushHeaders.mockImplementation(() => {
      throw Object.assign(new Error('Cannot set headers after they are sent'), { code: 'ERR_HTTP_HEADERS_SENT' });
    });
    await expect(service.stream(params(res, fakeReq()))).rejects.toMatchObject({ code: 'ERR_HTTP_HEADERS_SENT' });
    expect(plugin.subscribe).not.toHaveBeenCalled();
    expect(service.openCount).toBe(0);

    const next = fakeRes();
    const done = service.stream(params(next, fakeReq()));
    await tick(5);
    expect(service.openCount).toBe(1);
    next.emit('close');
    await done;
  });

  it('refuses with 429 STREAM_LIMIT per user, and counts anonymous viewers by client IP', async () => {
    const { service, plugin } = setup({ QUERY_STREAM_MAX_PER_USER: '1' });
    const res1 = fakeRes();
    const res2 = fakeRes();
    const first = service.stream(params(res1, fakeReq('10.0.0.1'), { user: undefined }));
    await tick(5);
    const refused = fakeRes();
    const req = Object.assign(fakeReq('10.0.0.1'), { url: '/api/data-queries/q-1/stream' });
    await service.stream(params(refused, req, { user: undefined }));
    // Written directly: AllExceptionsFilter would drop `code` and `limit` from a thrown HttpException.
    expect(refused.status).toHaveBeenCalledWith(429);
    expect(refused.json).toHaveBeenCalledWith({
      statusCode: 429,
      timestamp: expect.any(String),
      path: '/api/data-queries/q-1/stream',
      message: 'Too many open live queries (user limit)',
      code: 'STREAM_LIMIT',
      limit: 'user',
    });
    expect(refused.setHeader).not.toHaveBeenCalled();
    expect(refused.write).not.toHaveBeenCalled();
    expect(service.openCount).toBe(1);
    expect(plugin.subscribe).toHaveBeenCalledTimes(1);
    // Same req.ip (the proxy), different client: admitted.
    const second = service.stream(params(res2, fakeReq('10.0.0.2'), { user: undefined }));
    await tick(5);
    expect(service.openCount).toBe(2);
    res1.emit('close');
    res2.emit('close');
    await Promise.all([first, second]);
  });

  it('applies authored options for editor streams', async () => {
    const { service, dataQueriesService } = setup();
    const res = fakeRes();
    const editor = { ability: {} as any, dataSource: { id: 'ds-1' } as any };
    const done = service.stream(
      params(res, fakeReq(), { mode: 'edit', editor, body: { options: { topic: 'x' }, resolvedOptions: {} } })
    );
    await tick(5);
    expect(dataQueriesService.applyAuthoredRunOptions).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ id: 'q-1' }),
      { topic: 'x' },
      editor.ability,
      editor.dataSource,
      expect.anything(),
      'edit',
      expect.anything(),
      undefined
    );
    res.emit('close');
    await done;
  });

  it('never applies authored options for app (non-editor) streams', async () => {
    const { service, dataQueriesService } = setup();
    const res = fakeRes();
    const done = service.stream(params(res, fakeReq(), { body: { options: { topic: 'x' }, resolvedOptions: {} } }));
    await tick(5);
    expect(dataQueriesService.applyAuthoredRunOptions).not.toHaveBeenCalled();
    res.emit('close');
    await done;
  });

  it('turns a subscribe failure into an error frame, and a normal end into end source_closed', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const failing = setup(
      {},
      jest
        .fn()
        .mockRejectedValue(Object.assign(new Error('broker down'), { data: { code: 'SOURCE_ERROR', retryable: true } }))
    );
    const res1 = fakeRes();
    await failing.service.stream(params(res1, fakeReq()));
    // The source never became ready, so no open frame: the app must not report success.
    expect(events(res1)).toEqual(['error']);
    expect(res1.chunks.join('')).toContain('"retryable":true');
    expect(failing.service.openCount).toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('broker down'));
    warn.mockRestore();

    const ending = setup({}, jest.fn().mockResolvedValue(undefined));
    const res2 = fakeRes();
    await ending.service.stream(params(res2, fakeReq()));
    expect(res2.chunks.join('')).toContain('"reason":"source_closed"');
  });

  it("sends the plugin's description of a failure, as a failed run returns it", async () => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const refused = Object.assign(new Error('Could not get an OAuth token'), {
      description: 'Failed to fetch token: Response code 401 (Unauthorized)',
      data: { code: 'AUTHORIZATION_FAILED', retryable: false },
    });
    const { service } = setup({}, jest.fn().mockRejectedValue(refused));
    const res = fakeRes();
    await service.stream(params(res, fakeReq()));
    expect(res.chunks.join('')).toContain('"description":"Failed to fetch token: Response code 401 (Unauthorized)"');
  });

  it('sends open only once the plugin reports the source ready', async () => {
    let ctx: any;
    const { service } = setup(
      {},
      jest.fn(async (_s, _q, _id, _u, context) => {
        ctx = context;
        await new Promise<void>((resolve) => context.signal.addEventListener('abort', () => resolve()));
      })
    );
    const res = fakeRes();
    const done = service.stream(params(res, fakeReq()));
    await tick(30);
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'text/event-stream');
    expect(events(res)).toEqual([]);
    ctx.ready();
    ctx.ready();
    ctx.emit([{ value: 1 }]);
    await tick(30);
    expect(events(res)).toEqual(['open', 'messages']);
    expect(frames(res, 'open')).toEqual([{ maxBufferSize: 50 }]);
    res.emit('close');
    await done;
  });

  it('sends a non-retryable error and no open frame when the source fails before it is ready', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { service } = setup(
      {},
      jest.fn(async () => {
        await tick(15);
        throw Object.assign(new Error('Could not connect to Kafka'), {
          data: { code: 'CONNECT_FAILED', retryable: false },
        });
      })
    );
    const res = fakeRes();
    await service.stream(params(res, fakeReq()));
    expect(events(res)).toEqual(['error']);
    expect(frames(res, 'error')).toEqual([
      { code: 'CONNECT_FAILED', message: 'Could not connect to Kafka', retryable: false },
    ]);
    warn.mockRestore();
  });

  it('drops batches while the response buffer is over QUERY_STREAM_MAX_WRITE_BUFFER_BYTES', async () => {
    let ctx: any;
    const { service } = setup(
      { QUERY_STREAM_MAX_WRITE_BUFFER_BYTES: '100' },
      jest.fn(async (_s, _q, _id, _u, context) => {
        ctx = context;
        context.ready();
        await new Promise<void>((resolve) => context.signal.addEventListener('abort', () => resolve()));
      })
    );
    const res = fakeRes();
    const done = service.stream(params(res, fakeReq()));
    await tick(30);
    res.writableLength = 101;
    ctx.emit([{ value: 1 }, { value: 2 }]);
    await tick(30);
    expect(events(res)).toEqual(['open']);
    res.writableLength = 0;
    ctx.emit([{ value: 3 }]);
    await tick(30);
    expect(frames(res, 'messages')).toEqual([{ messages: [{ value: 3 }], dropped: 2 }]);
    res.emit('close');
    await done;
  });

  it('ends a preview at the preview max duration and aborts the subscription', async () => {
    const { service, plugin } = setup({ QUERY_STREAM_PREVIEW_MAX_DURATION_MS: '1000' });
    const res = fakeRes();
    await service.stream(params(res, fakeReq(), { body: { resolvedOptions: {}, preview: true } }));
    expect(plugin.subscribe.mock.calls[0][4].signal.aborted).toBe(true);
    expect(frames(res, 'end')).toEqual([{ reason: 'max_duration' }]);
    expect(service.openCount).toBe(0);
  });

  it('ends every open stream with server_shutdown', async () => {
    const { service } = setup();
    const res = fakeRes();
    const done = service.stream(params(res, fakeReq()));
    await tick(5);
    service.beforeApplicationShutdown();
    await done;
    expect(res.chunks.join('')).toContain('"reason":"server_shutdown"');
    expect(service.openCount).toBe(0);
  });

  describe('audit log', () => {
    // ResponseInterceptor writes one DATA_QUERY_RUN entry from these locals when the handler completes.
    const auditOf = (res: any) => res.locals[AUDIT_LOGS_REQUEST_CONTEXT_KEY];

    it('records the same audit-log locals a run records, for a stream that ends', async () => {
      const { service, util, repository } = setup({}, jest.fn().mockResolvedValue(undefined));
      repository.getOneById.mockResolvedValue({ id: 'q-1', name: 'orders', options: {} });
      util.resolveQueryExecution.mockResolvedValue({
        ...(await util.resolveQueryExecution()),
        dataSource: { id: 'ds-1', name: 'kafka', kind: 'kafka' },
        effectiveAppName: 'Orders app',
      });
      const res = fakeRes();

      await service.stream(params(res, fakeReq()));

      expect(auditOf(res)).toEqual({
        userId: 'u-1',
        organizationId: 'org-1',
        resourceId: 'q-1',
        resourceName: 'orders',
        metadata: {
          status: 'success',
          queryError: {},
          duration: expect.any(Number),
          parsedQueryOptions: { buffer_size: '50' },
          appId: 'app-1',
          appName: 'Orders app',
          dataSourceType: 'kafka',
        },
        resourceData: { dataSourceId: 'ds-1', dataSourceName: 'kafka' },
      });
    });

    it('records a failed stream as a failed run', async () => {
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { service } = setup({}, jest.fn().mockRejectedValue(new Error('broker down')));
      const res = fakeRes();

      await service.stream(params(res, fakeReq()));

      expect(auditOf(res).metadata).toMatchObject({ status: 'failure', queryError: { message: 'broker down' } });
      warn.mockRestore();
    });

    it('records nothing for a refused stream, or for an anonymous viewer', async () => {
      const refused = setup({ QUERY_STREAM_MAX_PER_USER: '0' });
      const res1 = fakeRes();
      await refused.service.stream(params(res1, fakeReq()));
      expect(res1.status).toHaveBeenCalledWith(429);
      expect(refused.plugin.subscribe).not.toHaveBeenCalled();
      expect(auditOf(res1)).toBeUndefined();

      const anonymous = setup({}, jest.fn().mockResolvedValue(undefined));
      const res2 = fakeRes();
      await anonymous.service.stream(params(res2, fakeReq(), { user: undefined }));
      expect(auditOf(res2)).toBeUndefined();
    });
  });
});
