import type { Span } from '@opentelemetry/api';
import { BasicTracerProvider, InMemorySpanExporter, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-node';
import { EXPRESS_INSTRUMENTATION_CONFIG, UrlRedactionSpanProcessor } from '@otel/instrumentation-config';

const exporter = new InMemorySpanExporter();
const provider = new BasicTracerProvider({
  spanProcessors: [new UrlRedactionSpanProcessor(), new SimpleSpanProcessor(exporter)],
});

type ExpressInfo = Parameters<NonNullable<typeof EXPRESS_INSTRUMENTATION_CONFIG.requestHook>>[1];

function record(attributes: Record<string, string>, hook?: (span: Span) => void) {
  const span = provider.getTracer('test').startSpan('original name', { attributes });
  hook?.(span);
  span.end();
  return exporter.getFinishedSpans()[0];
}

const expressSpan = (request: Record<string, unknown>) =>
  record({}, (span) =>
    EXPRESS_INSTRUMENTATION_CONFIG.requestHook?.(span, {
      request,
      layerType: 'request_handler',
    } as unknown as ExpressInfo)
  );

describe('What server spans may carry', () => {
  beforeEach(() => exporter.reset());
  afterAll(() => provider.shutdown());

  describe('Express spans', () => {
    it('never records the request body', () => {
      const span = expressSpan({
        method: 'POST',
        route: { path: '/api/ai/conversation/message' },
        body: { prompt: 'synthetic private prompt' },
      });
      expect(JSON.stringify(span.attributes)).not.toContain('synthetic private prompt');
      expect(span.attributes).not.toHaveProperty('http.body');
    });

    it('names the span after the route template and keeps ids as params', () => {
      const span = expressSpan({
        method: 'GET',
        path: '/api/apps/app-1',
        route: { path: '/api/apps/:id' },
        params: { id: 'app-1' },
      });
      expect(span.name).toBe('GET /api/apps/:id');
      expect(span.attributes).toEqual({
        'http.params': '{"id":"app-1"}',
      });
    });

    it('keeps params when ToolJet is served under a sub path', () => {
      const span = expressSpan({ method: 'GET', route: { path: '/tj/api/apps/:id' }, params: { id: 'app-1' } });
      expect(span.attributes).toEqual({ 'http.params': '{"id":"app-1"}' });
    });

    it('does not trace body parsers', () => {
      const ignored = EXPRESS_INSTRUMENTATION_CONFIG.ignoreLayers as RegExp[];
      for (const parser of ['jsonParser', 'urlencodedParser']) {
        expect(ignored.some((pattern) => pattern.test(`middleware - ${parser}`))).toBe(true);
      }
    });

    it('keeps mounted apps, whose path is part of http.route', () => {
      const ignored = EXPRESS_INSTRUMENTATION_CONFIG.ignoreLayers as RegExp[];
      expect(ignored.some((pattern) => pattern.test('middleware - handler'))).toBe(false);
    });

    it('leaves spans without a matched route alone instead of using the raw path', () => {
      const span = expressSpan({ method: 'GET', path: '/api/workflow-approvals/synthetic-token' });
      expect(span.name).toBe('original name');
      expect(span.attributes).toEqual({});
    });

    it('ignores wildcard middleware routes', () => {
      const span = expressSpan({
        method: 'GET',
        route: { path: '/api/{*path}' },
        params: { path: ['workflow-approvals', 'synthetic-token'] },
      });
      expect(span.name).toBe('original name');
      expect(span.attributes).toEqual({});
    });

    it('hides invitation tokens in the query', () => {
      const span = expressSpan({
        method: 'GET',
        route: { path: '/api/onboarding/verify-invite-token' },
        query: { token: 'synthetic-account', organizationToken: 'synthetic-workspace', page: '2' },
      });
      expect(span.attributes['http.query']).toBe('{"token":"[REDACTED]","organizationToken":"[REDACTED]","page":"2"}');
    });
  });

  describe('URLs on any span', () => {
    it('drops the query string from every URL attribute', () => {
      const span = record({
        'http.url': 'https://api.example.com/v1/items?sig=synthetic-secret',
        'http.target': '/v1/items?sig=synthetic-secret',
        'url.full': 'https://api.example.com/v1/items?sig=synthetic-secret',
        'url.path': '/v1/items',
        'url.query': 'sig=synthetic-secret',
      });
      expect(span.attributes).toEqual({
        'http.url': 'https://api.example.com/v1/items',
        'http.target': '/v1/items',
        'url.full': 'https://api.example.com/v1/items',
        'url.path': '/v1/items',
        'url.query': '[REDACTED]',
      });
    });

    it.each([
      ['/reset-password/synthetic-token', '/reset-password/[REDACTED]'],
      ['/portal/reset-password/synthetic-token', '/portal/reset-password/[REDACTED]'],
      ['/Reset-Password/synthetic-token', '/Reset-Password/[REDACTED]'],
      ['/organization-invitations/synthetic-token', '/organization-invitations/[REDACTED]'],
      ['/invitations/synthetic-token/workspaces/synthetic-org', '/invitations/[REDACTED]/workspaces/[REDACTED]'],
      ['/api/workflow-approvals/synthetic-token/resolve', '/api/workflow-approvals/[REDACTED]/resolve'],
    ])('hides the token in %s', (target, expected) => {
      expect(record({ 'http.target': target }).attributes['http.target']).toBe(expected);
    });

    it('keeps ordinary paths readable', () => {
      expect(record({ 'http.target': '/api/apps/app-1/versions' }).attributes['http.target']).toBe(
        '/api/apps/app-1/versions'
      );
    });
  });
});
