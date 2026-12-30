import { IncomingMessage, ServerResponse } from 'http';
import { SpanStatusCode, type Span, type TextMapPropagator } from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { type ExpressInstrumentationConfig } from '@opentelemetry/instrumentation-express';
import type { HttpInstrumentationConfig } from '@opentelemetry/instrumentation-http';
import type { PgInstrumentationConfig } from '@opentelemetry/instrumentation-pg';
import { BatchSpanProcessor, type ReadableSpan, type SpanProcessor } from '@opentelemetry/sdk-trace-node';
import { requestBodyAttributes } from './request-body';
import { REDACTED, sanitizeSpanUrl, sanitizeTraceObject } from './sanitize';
import { getTooljetEdition } from '../helpers/utils.helper';
import { TOOLJET_EDITIONS } from '../modules/app/constants';

// Old and stable semconv names, incoming and outgoing.
const URL_ATTRIBUTES = ['http.url', 'http.target', 'url.full', 'url.path'];

/** Cleans URLs on every span, whichever library made it: both the HTTP and Nest instrumentations set them. */
export class UrlRedactionSpanProcessor implements SpanProcessor {
  onStart(span: Parameters<SpanProcessor['onStart']>[0]): void {
    for (const name of URL_ATTRIBUTES) {
      const url = span.attributes[name];
      if (typeof url === 'string') span.setAttribute(name, sanitizeSpanUrl(url));
    }
    if (span.attributes['url.query']) span.setAttribute('url.query', REDACTED);
  }
  onEnd(): void {}
  async forceFlush(): Promise<void> {}
  async shutdown(): Promise<void> {}
}

const TRANSACTION_CONTROL = /^\s*(BEGIN|START TRANSACTION|COMMIT)\b/i;
const SLOW_TRANSACTION_CONTROL_MS = 100;

/** Drops quick BEGIN/COMMIT spans, about a third of a request. Slow or failed ones still matter. */
export class QuietBatchSpanProcessor extends BatchSpanProcessor {
  onEnd(span: ReadableSpan): void {
    const statement = span.attributes['db.statement'];
    const [seconds, nanos] = span.duration;
    const quick = seconds * 1e3 + nanos / 1e6 < SLOW_TRANSACTION_CONTROL_MS;
    const failed = span.status.code === SpanStatusCode.ERROR;
    if (quick && !failed && typeof statement === 'string' && TRANSACTION_CONTROL.test(statement)) return;
    super.onEnd(span);
  }
}

/**
 * Cloud calls customers' APIs and AI providers, so trace IDs are only sent where code adds them.
 * Self-hosted keeps sending them: its own services may join the trace.
 */
export const tracePropagator = (): TextMapPropagator => {
  const w3c = new W3CTraceContextPropagator();
  if (getTooljetEdition() !== TOOLJET_EDITIONS.Cloud) return w3c;
  return {
    inject: () => undefined,
    extract: (context, carrier, getter) => w3c.extract(context, carrier, getter),
    fields: () => [],
  };
};

export const HTTP_INSTRUMENTATION_CONFIG: HttpInstrumentationConfig = {
  ignoreIncomingRequestHook: (request) => {
    const url = request.url || '';
    return url.includes('/api/health') || url.includes('/api/mcp-oauth/');
  },
  // Runs as the response ends, once the status is known. Outgoing calls get an IncomingMessage here.
  applyCustomAttributesOnSpan: (span, request, response) => {
    if (response instanceof ServerResponse && response.statusCode >= 400) {
      span.setAttributes(requestBodyAttributes(request as IncomingMessage));
    }
  },
};

export const EXPRESS_INSTRUMENTATION_CONFIG: ExpressInstrumentationConfig = {
  // Named global middleware adds nothing: the request span already shows its time and errors. `handler` must stay:
  // it is a mounted app (like the queue dashboard), whose path http.route needs. Nest's own middleware shares that name.
  ignoreLayers: [/^middleware - (?!handler$)/],
  requestHook: (span: Span, { request }) => {
    // Route template only, to keep span names low-cardinality.
    const route = request.route?.path;
    if (typeof route !== 'string' || !route.includes('/api/') || route.endsWith('/api/health')) return;
    // Wildcard layers are global middleware, not a route.
    if (route.includes('*') || route.includes('/mcp-oauth/')) return;

    span.updateName(`${request.method} ${route}`);

    if (request.params && Object.keys(request.params).length > 0) {
      span.setAttribute('http.params', JSON.stringify(sanitizeTraceObject(request.params)));
    }
    if (request.query && Object.keys(request.query).length > 0) {
      span.setAttribute('http.query', JSON.stringify(sanitizeTraceObject(request.query)));
    }
    // No body here: ./request-body.ts describes it, for failed requests only.
  },
};

export const PG_INSTRUMENTATION_CONFIG: PgInstrumentationConfig = {
  // SQL text and parameter count are enough to debug a query.
  enhancedDatabaseReporting: false,
  responseHook: (span: Span, responseInfo) => {
    // Add more detailed DB query information
    if (responseInfo?.data) {
      span.setAttribute('db.rows_affected', responseInfo.data.rowCount || 0);
    }
  },
  requestHook: (span: Span, requestInfo) => {
    // Add query execution context
    if (requestInfo?.query) {
      // Truncate very long queries for better readability
      const query = requestInfo.query.text || '';
      const truncatedQuery = query.length > 500 ? query.substring(0, 500) + '...' : query;
      span.setAttribute('db.statement', truncatedQuery);

      // Add query parameter count if available
      if (requestInfo.query.values) {
        span.setAttribute('db.query_parameters_count', requestInfo.query.values.length);
      }
    }
  },
};
