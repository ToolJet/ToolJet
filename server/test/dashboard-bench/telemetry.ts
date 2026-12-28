import { metrics } from '@opentelemetry/api';
import {
  AggregationTemporality,
  DataPointType,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
} from '@opentelemetry/sdk-metrics';
import { ATTR, METRIC } from '@otel/semconv';

export function observeDashboard() {
  const reader = new PeriodicExportingMetricReader({
    exporter: new InMemoryMetricExporter(AggregationTemporality.CUMULATIVE),
    exportIntervalMillis: 3600000,
  });
  const provider = new MeterProvider({ readers: [reader] });
  expect(metrics.setGlobalMeterProvider(provider)).toBe(true);
  afterAll(async () => {
    metrics.disable();
    await provider.shutdown();
  });

  return async (mode: string) => {
    const { resourceMetrics, errors } = await reader.collect();
    expect(errors).toEqual([]);
    let lists = 0;
    let queries = 0;
    for (const metric of resourceMetrics.scopeMetrics.flatMap((scope) => scope.metrics)) {
      if (metric.dataPointType !== DataPointType.HISTOGRAM) continue;
      for (const { attributes, value } of metric.dataPoints) {
        if (attributes[ATTR.DASHBOARD_RESOURCE] !== 'data-source' || attributes[ATTR.DASHBOARD_MODE] !== mode) continue;
        if (metric.descriptor.name === METRIC.DASHBOARD_DURATION && attributes[ATTR.DASHBOARD_PHASE] === 'list') {
          lists += value.count;
        }
        if (metric.descriptor.name === METRIC.DASHBOARD_QUERIES) queries += value.sum ?? 0;
      }
    }
    return { lists, queries };
  };
}
