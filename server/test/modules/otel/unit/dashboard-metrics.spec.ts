import { context, metrics } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { ATTR, METRIC } from '@otel/semconv';
import {
  initializeDashboardMetrics,
  measureDashboardList,
  measureDashboardPhase,
  countDashboardQuery,
} from '@otel/dashboard-metrics';
import { initializeFrontendMetrics, recordFrontendMetricsBatch } from '@otel/frontend-metrics';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { IngestFrontendMetricsDto } from '@modules/frontend-metrics/dto/ingest.dto';

/** @group platform */
describe('dashboard telemetry', () => {
  const record = jest.fn();
  beforeAll(() => {
    context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
    jest.spyOn(metrics, 'getMeter').mockReturnValue({
      createHistogram: (name: string) => ({ record: (...args: unknown[]) => record(name, ...args) }),
      createCounter: () => ({ add: jest.fn() }),
    } as unknown as ReturnType<typeof metrics.getMeter>);
  });
  afterAll(() => {
    context.disable();
    jest.restoreAllMocks();
  });
  beforeEach(() => record.mockClear());

  it('does no work before SDK initialization', async () => {
    await expect(measureDashboardList('front-end', 'root', async () => 7)).resolves.toBe(7);
    expect(record).not.toHaveBeenCalled();
  });

  it('isolates overlapping requests and preserves errors', async () => {
    initializeDashboardMetrics();
    const failure = new Error('sensitive');
    countDashboardQuery();
    await Promise.all([
      measureDashboardList('front-end', 'root', async () => {
        countDashboardQuery();
        await measureDashboardPhase('page', async () => {
          await Promise.resolve();
          countDashboardQuery();
        });
      }),
      expect(
        measureDashboardList('module', 'folder', async () => {
          countDashboardQuery();
          throw failure;
        })
      ).rejects.toBe(failure),
    ]);
    expect(record).toHaveBeenCalledWith(
      METRIC.DASHBOARD_QUERIES,
      2,
      expect.objectContaining({ [ATTR.DASHBOARD_MODE]: 'root' })
    );
    expect(record).toHaveBeenCalledWith(
      METRIC.DASHBOARD_QUERIES,
      1,
      expect.objectContaining({ [ATTR.ERROR_TYPE]: 'error' })
    );
    expect(record).toHaveBeenCalledWith(
      METRIC.DASHBOARD_DURATION,
      expect.any(Number),
      expect.objectContaining({ [ATTR.DASHBOARD_PHASE]: 'page' })
    );
    expect(JSON.stringify(record.mock.calls)).not.toContain('sensitive');
  });

  it('ingests seconds with bounded labels and ignores invalid beacons', async () => {
    initializeFrontendMetrics();
    const attrs = { mode: 'search', resource: 'module', source: 'cached', 'app.name': 'secret' };
    const event = { type: 'dashboard_ready' as const, firstSeen: 1, value: 125, attrs };
    const batch = { collected_at: new Date().toISOString(), events: [event] };
    expect(await validate(plainToInstance(IngestFrontendMetricsDto, batch))).toEqual([]);
    recordFrontendMetricsBatch(
      { ...batch, events: [event, { ...event, value: -1 }, { ...event, attrs: { ...attrs, mode: 'secret' } }] },
      { organizationId: 'secret' }
    );
    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(METRIC.DASHBOARD_READY, 0.125, {
      [ATTR.DASHBOARD_MODE]: 'search',
      [ATTR.DASHBOARD_RESOURCE]: 'module',
      [ATTR.DASHBOARD_SOURCE]: 'cached',
    });
  });

  it('records only bounded Data Sources measurements and drops private dimensions', async () => {
    initializeFrontendMetrics();
    const attrs = {
      resource: 'data-source',
      mode: 'inline-folder',
      source: 'waited',
      fetchMs: 80,
      renderMs: 15,
      search: 'private',
    };
    const event = { type: 'dashboard_ready' as const, firstSeen: 1, value: 100, attrs };
    const batch = {
      collected_at: new Date().toISOString(),
      events: [
        event,
        { ...event, attrs: { ...attrs, mode: 'folder', source: 'cached' } },
        { ...event, attrs: { ...attrs, mode: 'root', fetchMs: -1, renderMs: 'secret' } },
        { ...event, attrs: { ...attrs, mode: 'search', source: 'private' } },
        { ...event, attrs: { ...attrs, mode: 'private' } },
        { ...event, attrs: { ...attrs, resource: 'module' } },
      ],
    };
    expect(await validate(plainToInstance(IngestFrontendMetricsDto, batch))).toEqual([]);
    recordFrontendMetricsBatch(batch, { organizationId: 'private' });
    const labels = {
      [ATTR.DASHBOARD_RESOURCE]: 'data-source',
      [ATTR.DASHBOARD_MODE]: 'inline-folder',
      [ATTR.DASHBOARD_SOURCE]: 'waited',
    };
    expect(record.mock.calls).toEqual([
      [METRIC.DASHBOARD_READY, 0.1, labels],
      ['tooljet.frontend.dashboard.fetch.duration', 0.08, labels],
      ['tooljet.frontend.dashboard.render.duration', 0.015, labels],
      [METRIC.DASHBOARD_READY, 0.1, { ...labels, [ATTR.DASHBOARD_MODE]: 'folder', [ATTR.DASHBOARD_SOURCE]: 'cached' }],
      [METRIC.DASHBOARD_READY, 0.1, { ...labels, [ATTR.DASHBOARD_MODE]: 'root' }],
    ]);
  });
});
