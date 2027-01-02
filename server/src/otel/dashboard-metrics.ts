import {
  context,
  createContextKey,
  metrics,
  SpanStatusCode,
  trace,
  type Attributes,
  type Histogram,
} from '@opentelemetry/api';
import { ATTR, BUCKETS_SECONDS, METRIC } from './semconv';

type Phase =
  | 'list'
  | 'scope'
  | 'branch'
  | 'permissions'
  | 'git'
  | 'fetch'
  | 'counts'
  | 'folder_header'
  | 'visibility'
  | 'page'
  | 'enrichment';
type RequestState = { labels: Attributes; queries: number };
const key = createContextKey('tooljet.dashboard.list');
let duration: Histogram | undefined;
let resultCount: Histogram | undefined;
let queries: Histogram | undefined;

export function initializeDashboardMetrics() {
  const meter = metrics.getMeter('tooljet-dashboard');
  duration = meter.createHistogram(METRIC.DASHBOARD_DURATION, {
    unit: 's',
    description: 'Dashboard list service and nested phase wall time',
    advice: { explicitBucketBoundaries: [...BUCKETS_SECONDS.DASHBOARD] },
  });
  resultCount = meter.createHistogram(METRIC.DASHBOARD_RESULT_COUNT, {
    unit: '1',
    description: 'Entries returned per successful dashboard list page',
    advice: { explicitBucketBoundaries: [0, 1, 5, 10, 20, 25, 30, 40, 50] },
  });
  queries = meter.createHistogram(METRIC.DASHBOARD_QUERIES, {
    unit: '1',
    description: 'PostgreSQL calls observed per dashboard list service invocation',
    advice: { explicitBucketBoundaries: [0, 1, 2, 4, 8, 12, 16, 20, 24, 32, 48, 64, 100, 200] },
  });
}

function currentRequest(): RequestState | undefined {
  return context.active().getValue(key) as RequestState | undefined;
}

// Called by the existing pg instrumentation. Never retain SQL, parameters or identifiers.
export function countDashboardQuery() {
  if (!queries) return;
  const state = currentRequest();
  if (state) state.queries++;
}

// Called on the list span. Keep both requested and returned sizes out of metric labels.
export function recordDashboardPage(pageSize: number, entries: number) {
  const state = resultCount && currentRequest();
  if (!state) return;
  resultCount.record(entries, state.labels);
  trace.getActiveSpan()?.setAttribute(ATTR.DASHBOARD_PAGE_SIZE, pageSize);
}

export function measureDashboardList<T>(
  resource: string,
  mode: 'root' | 'search' | 'folder',
  run: () => Promise<T>
): Promise<T> {
  if (!duration) return run();
  const state: RequestState = {
    labels: { [ATTR.DASHBOARD_RESOURCE]: resource, [ATTR.DASHBOARD_MODE]: mode },
    queries: 0,
  };
  return context.with(context.active().setValue(key, state), () => measureDashboardPhase('list', run));
}

export function measureDashboardPhase<T>(phase: Phase, run: () => Promise<T>): Promise<T> {
  const state = duration && currentRequest();
  if (!state) return run();
  const labels = { ...state.labels, [ATTR.DASHBOARD_PHASE]: phase };
  return trace
    .getTracer('tooljet-dashboard')
    .startActiveSpan(`dashboard.${phase}`, { attributes: labels }, async (span) => {
      const start = performance.now();
      let failed = false;
      try {
        return await run();
      } catch (error) {
        failed = true;
        span.setStatus({ code: SpanStatusCode.ERROR });
        throw error;
      } finally {
        const outcome = failed ? { [ATTR.ERROR_TYPE]: 'error' } : {};
        duration.record((performance.now() - start) / 1000, { ...labels, ...outcome });
        if (phase === 'list') {
          queries.record(state.queries, { ...state.labels, ...outcome });
          span.setAttribute(ATTR.DASHBOARD_QUERIES, state.queries);
        }
        span.end();
      }
    });
}
