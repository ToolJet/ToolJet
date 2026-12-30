import { ClientRequest, IncomingMessage, ServerResponse } from 'http';
import { Socket } from 'net';
import { BasicTracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-node';
import { HTTP_INSTRUMENTATION_CONFIG } from '@otel/instrumentation-config';

const exporter = new InMemorySpanExporter();
const provider = new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });

type Failed = { status?: number; url?: string; body?: unknown; contentLength?: string; encoding?: string };

function attributesFor({ status = 400, url = '/api/apps', body, contentLength, encoding }: Failed) {
  const request = Object.assign(new IncomingMessage(new Socket()), { url, body });
  request.headers['content-length'] = contentLength ?? String(JSON.stringify(body)?.length ?? 0);
  if (encoding) request.headers['content-encoding'] = encoding;
  const response = Object.assign(new ServerResponse(request), { statusCode: status });
  const span = provider.getTracer('test').startSpan('request');
  HTTP_INSTRUMENTATION_CONFIG.applyCustomAttributesOnSpan?.(span, request, response);
  span.end();
  return exporter.getFinishedSpans()[0].attributes;
}

const shapeOf = (body: unknown) => JSON.parse(attributesFor({ body })['tooljet.request.body_shape'] as string);

describe('Request body on failed request spans', () => {
  const saved = { mode: process.env.OTEL_REQUEST_BODY, edition: process.env.TOOLJET_EDITION };

  beforeEach(() => {
    exporter.reset();
    delete process.env.OTEL_REQUEST_BODY;
    process.env.TOOLJET_EDITION = 'ee';
  });
  afterAll(async () => {
    for (const [name, value] of [
      ['OTEL_REQUEST_BODY', saved.mode],
      ['TOOLJET_EDITION', saved.edition],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await provider.shutdown();
  });

  describe('shape (default)', () => {
    it('records field names, types and sizes but no values', () => {
      const body = { name: 'synthetic-name', count: 3, live: true, icon: null, options: [1, 2], meta: { slug: 'abc' } };
      expect(shapeOf(body)).toEqual({
        name: 'string(14)',
        count: 'number',
        live: 'boolean',
        icon: 'null',
        options: 'array(2)',
        meta: { slug: 'string(3)' },
      });
    });

    it('does not record a name that is not a plain field name', () => {
      const body = { '{"email":"a@example.com","value":"synthetic"}': '', ['x'.repeat(65)]: 1, 'user.first-name': 'a' };
      expect(shapeOf(body)).toEqual({
        '[field 1]': 'string(0)',
        '[field 2]': 'number',
        'user.first-name': 'string(1)',
      });
    });

    it('does not reveal the length of a secret', () => {
      expect(shapeOf({ password: 'synthetic', smtpPassword: 'synthetic' })).toEqual({
        password: 'string',
        smtpPassword: 'string',
      });
    });

    it('stops at two levels', () => {
      expect(shapeOf({ a: { b: { c: 1, d: 2 } } })).toEqual({ a: { b: 'object(2)' } });
    });

    it('stops at 50 fields and says how many it left out', () => {
      const body = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`field${i}`, i]));
      const shape = shapeOf(body);
      expect(Object.keys(shape)).toHaveLength(51);
      expect(shape['…']).toBe('10 more');
    });

    it('handles a body that is a list', () => {
      expect(shapeOf([{ id: 1 }])).toBe('array(1)');
    });

    it('is used when the setting is not a known value', () => {
      process.env.OTEL_REQUEST_BODY = 'yes';
      expect(attributesFor({ body: { a: 1 } })).toEqual({ 'tooljet.request.body_shape': '{"a":"number"}' });
    });
  });

  describe('full', () => {
    beforeEach(() => (process.env.OTEL_REQUEST_BODY = 'full'));

    it('records the body with secret fields hidden', () => {
      const body = { name: 'orders', apiKey: 'synthetic', nested: { gitLabProjectAccessToken: 'synthetic' } };
      expect(attributesFor({ body })).toEqual({
        'tooljet.request.body':
          '{"name":"orders","apiKey":"[REDACTED]","nested":{"gitLabProjectAccessToken":"[REDACTED]"}}',
      });
    });

    it('cuts long bodies at 4096 characters', () => {
      const recorded = attributesFor({ body: { text: 'x'.repeat(10_000) } })['tooljet.request.body'];
      expect(recorded).toHaveLength(4096);
    });

    it.each([
      '/api/authenticate',
      '/tooljet/api/authenticate/org-1?x=1',
      '/api/ai/update-key',
      '/api/organization-constants',
      '/api/data-sources/ds-1',
      '/api/profile/password',
      '/api/v2/ext/users',
      '/api/data-queries/query-1',
    ])('falls back to shape on %s, which exists to receive secrets', (url) => {
      expect(attributesFor({ url, body: { value: 'synthetic' } })).toEqual({
        'tooljet.request.body_shape': '{"value":"string(9)"}',
      });
    });

    it.each([
      ['large', '70000'],
      ['of unknown size', 'chunked'],
    ])('falls back to shape when the body is %s', (_label, contentLength) => {
      expect(attributesFor({ body: { a: 1 }, contentLength })).toEqual({
        'tooljet.request.body_shape': '{"a":"number"}',
      });
    });

    it('falls back to shape when the body is compressed, since its real size is unknown', () => {
      expect(attributesFor({ body: { a: 1 }, encoding: 'gzip' })).toEqual({
        'tooljet.request.body_shape': '{"a":"number"}',
      });
    });

    it('falls back to shape on Cloud, where the data belongs to customers', () => {
      process.env.TOOLJET_EDITION = 'cloud';
      expect(attributesFor({ body: { a: 1 } })).toEqual({ 'tooljet.request.body_shape': '{"a":"number"}' });
    });
  });

  it('off records nothing', () => {
    process.env.OTEL_REQUEST_BODY = 'off';
    expect(attributesFor({ body: { a: 1 } })).toEqual({});
  });

  it.each([
    ['the request succeeded', { status: 201, body: { a: 1 } }],
    ['there was no body', { body: undefined }],
    ['the body was empty', { body: {} }],
  ])('records nothing when %s', (_label, request) => {
    expect(attributesFor(request)).toEqual({});
  });

  it('ignores outgoing calls', () => {
    const span = provider.getTracer('test').startSpan('outgoing');
    const response = Object.assign(new IncomingMessage(new Socket()), { statusCode: 500 });
    const request = { body: { a: 1 } } as unknown as ClientRequest;
    HTTP_INSTRUMENTATION_CONFIG.applyCustomAttributesOnSpan?.(span, request, response);
    span.end();
    expect(exporter.getFinishedSpans()[0].attributes).toEqual({});
  });
});
