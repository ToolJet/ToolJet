import { defaultTextMapGetter, defaultTextMapSetter, ROOT_CONTEXT, SpanStatusCode, trace } from '@opentelemetry/api';
import { BasicTracerProvider, InMemorySpanExporter } from '@opentelemetry/sdk-trace-node';
import { QuietBatchSpanProcessor, tracePropagator } from '@otel/instrumentation-config';

const TRACEPARENT = '00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01';

describe('Transaction spans', () => {
  const exporter = new InMemorySpanExporter();
  const provider = new BasicTracerProvider({ spanProcessors: [new QuietBatchSpanProcessor(exporter)] });
  beforeEach(() => exporter.reset());
  afterAll(() => provider.shutdown());

  const exported = async (statement: string, { ms = 1, failed = false } = {}) => {
    const span = provider
      .getTracer('test')
      .startSpan('pg.query', { startTime: 1000, attributes: { 'db.statement': statement } });
    if (failed) span.setStatus({ code: SpanStatusCode.ERROR });
    span.end(1000 + ms);
    await provider.forceFlush();
    return exporter.getFinishedSpans().length === 1;
  };

  it.each(['START TRANSACTION', 'BEGIN', 'COMMIT', 'commit'])('drops a quick %s', async (statement) => {
    expect(await exported(statement)).toBe(false);
  });

  it.each(['SELECT 1', 'UPDATE commits SET a = 1', 'ROLLBACK', 'INSERT INTO beginnings VALUES (1)'])(
    'keeps %s',
    async (statement) => {
      expect(await exported(statement)).toBe(true);
    }
  );

  it('keeps a slow or failed COMMIT', async () => {
    expect(await exported('COMMIT', { ms: 100 })).toBe(true);
    exporter.reset();
    expect(await exported('COMMIT', { failed: true })).toBe(true);
  });
});

describe('Trace IDs on outgoing requests', () => {
  const edition = process.env.TOOLJET_EDITION;
  afterEach(() => {
    if (edition === undefined) delete process.env.TOOLJET_EDITION;
    else process.env.TOOLJET_EDITION = edition;
  });

  it.each([
    ['cloud', undefined],
    ['ee', TRACEPARENT],
  ])('%s reads an incoming trace and sends %s', (name, sent) => {
    process.env.TOOLJET_EDITION = name;
    const propagator = tracePropagator();
    const context = propagator.extract(ROOT_CONTEXT, { traceparent: TRACEPARENT }, defaultTextMapGetter);
    expect(trace.getSpanContext(context)?.traceId).toBe('0af7651916cd43dd8448eb211c80319c');

    const headers: Record<string, string> = {};
    propagator.inject(context, headers, defaultTextMapSetter);
    expect(headers.traceparent).toBe(sent);
  });
});
