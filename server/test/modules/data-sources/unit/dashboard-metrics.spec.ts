import { context, metrics, SpanStatusCode, trace } from '@opentelemetry/api';
import { InMemorySpanExporter, NodeTracerProvider, SimpleSpanProcessor } from '@opentelemetry/sdk-trace-node';
import { DataSource } from 'typeorm';
import { User } from '@entities/user.entity';
import { DataSourcesDashboardService } from '@modules/data-sources/dashboard/dashboard.service';
import { countDashboardQuery, initializeDashboardMetrics } from '@otel/dashboard-metrics';
import { ATTR, METRIC } from '@otel/semconv';

const user = { id: 'private-user', organizationId: 'private-workspace' } as User;
const counts = { pinned: 0, folders: 0, data_sources: 0 };
const header = { id: 'private-folder', name: 'private-name', total: 0, pinned: 0 };

function listing(firstRow: typeof counts | typeof header, failure?: Error, page: object[] = []) {
  let reads = 0;
  let parallel = false;
  const database = {
    manager: {
      findOne: async () => {
        countDashboardQuery();
        return { id: 'private-branch' };
      },
    },
    query: async () => {
      const first = ++reads === 1;
      await Promise.resolve();
      countDashboardQuery();
      if (first) {
        parallel = reads === 2;
        return [firstRow];
      }
      if (failure) throw failure;
      return page;
    },
  };
  const service = new DataSourcesDashboardService(
    database as unknown as DataSource,
    { resourceActionsPermission: async () => ({ isAdmin: true }) } as unknown as ConstructorParameters<
      typeof DataSourcesDashboardService
    >[1],
    {
      getDetails: async () => ({ options: { defaultBranch: { id: 'private-default' } } }),
    } as unknown as ConstructorParameters<typeof DataSourcesDashboardService>[2],
    null,
    null,
    null,
    null
  );
  return { service, ranInParallel: () => parallel };
}

/**
 * @group platform
 */
describe('DataSourcesDashboardService list telemetry', () => {
  const exporter = new InMemorySpanExporter();
  const provider = new NodeTracerProvider({ spanProcessors: [new SimpleSpanProcessor(exporter)] });
  const record = jest.fn();

  beforeAll(() => {
    provider.register();
    jest.spyOn(metrics, 'getMeter').mockReturnValue({
      createHistogram: (name: string) => ({ record: (...args: unknown[]) => record(name, ...args) }),
    } as unknown as ReturnType<typeof metrics.getMeter>);
  });

  afterAll(async () => {
    await provider.shutdown();
    trace.disable();
    context.disable();
    jest.restoreAllMocks();
  });

  it('returns the same page and emits nothing without dashboard telemetry', async () => {
    await expect(listing(counts).service.list(user, { page: 1, page_size: 12 })).resolves.toEqual({
      page: 1,
      pageSize: 12,
      items: [],
      total: 0,
      counts,
      folder: null,
    });
    expect(exporter.getFinishedSpans()).toHaveLength(0);
    expect(record).not.toHaveBeenCalled();
  });

  describe('with dashboard telemetry', () => {
    beforeAll(() => initializeDashboardMetrics());
    beforeEach(() => {
      exporter.reset();
      record.mockClear();
    });

    it('isolates concurrent lists and keeps counts or folder header parallel with the page', async () => {
      const cases = [
        { mode: 'root', query: { page: 1, page_size: 10 }, source: listing(counts), queries: 2 },
        {
          mode: 'search',
          query: { page: 2, page_size: 20, search: 'private-term', folder_id: header.id },
          source: listing(counts),
          queries: 2,
        },
        {
          mode: 'folder',
          query: { page: 1, page_size: 30, folder_id: header.id, branch_id: 'private-branch' },
          source: listing(header, undefined, [
            { kind: 'data_source', id: 'private-id', owner_id: null, modified_by_id: null, folder_id: null },
          ]),
          queries: 3,
        },
      ];
      await Promise.all(cases.map(({ source, query }) => source.service.list(user, query)));
      for (const { mode, source, query, queries } of cases) {
        expect(source.ranInParallel()).toBe(true);
        const labels = { [ATTR.DASHBOARD_RESOURCE]: 'data-source', [ATTR.DASHBOARD_MODE]: mode };
        expect(record).toHaveBeenCalledWith(METRIC.DASHBOARD_QUERIES, queries, labels);
        expect(record).toHaveBeenCalledWith('tooljet.dashboard.result.count', mode === 'folder' ? 1 : 0, labels);
        const phases = [
          'list',
          'scope',
          'branch',
          'permissions',
          'git',
          'fetch',
          mode === 'folder' ? 'folder_header' : 'counts',
          'page',
          'enrichment',
        ];
        for (const phase of phases) {
          expect(record).toHaveBeenCalledWith(METRIC.DASHBOARD_DURATION, expect.any(Number), {
            ...labels,
            [ATTR.DASHBOARD_PHASE]: phase,
          });
        }
        const spans = exporter.getFinishedSpans().filter((span) => span.attributes[ATTR.DASHBOARD_MODE] === mode);
        expect(spans.map((span) => span.attributes[ATTR.DASHBOARD_PHASE]).sort()).toEqual(phases.sort());
        expect(spans.find((span) => span.name === 'dashboard.list').attributes).toMatchObject({
          'tooljet.dashboard.page_size': query.page_size,
          [ATTR.DASHBOARD_QUERIES]: queries,
        });
        expect(JSON.stringify(spans.map((span) => span.attributes))).not.toContain('private-');
      }
      expect(record).toHaveBeenCalledTimes(33);
    });

    it('rethrows the original read error and closes the failed page, fetch and list spans', async () => {
      const error = new Error('private-failure');
      await expect(listing(counts, error).service.list(user, { page: 1, page_size: 10 })).rejects.toBe(error);
      const failed = exporter.getFinishedSpans().filter((span) => span.status.code === SpanStatusCode.ERROR);
      expect(failed.map((span) => span.name)).toEqual(['dashboard.page', 'dashboard.fetch', 'dashboard.list']);
      expect(record).toHaveBeenCalledWith(METRIC.DASHBOARD_QUERIES, 2, {
        [ATTR.DASHBOARD_RESOURCE]: 'data-source',
        [ATTR.DASHBOARD_MODE]: 'root',
        [ATTR.ERROR_TYPE]: 'error',
      });
      expect(record.mock.calls.map(([name]) => name)).not.toContain('tooljet.dashboard.result.count');
      expect(JSON.stringify(record.mock.calls)).not.toContain(error.message);
    });
  });
});
