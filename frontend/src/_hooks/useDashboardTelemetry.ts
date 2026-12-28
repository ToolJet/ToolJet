import { useLayoutEffect, useMemo, useRef } from 'react';
import { recordDashboardReady } from '@/_services/frontend-metrics.service';
import type { TAppType } from '@/pages/AppsDashboard/helper';

// Local identity only. The key includes private search/branch data and must never leave this hook.
export function useDashboardTelemetry(
  key: string,
  resource: TAppType | 'data-source',
  mode: 'root' | 'search' | 'folder' | 'inline-folder',
  enabled: boolean,
  ready: boolean,
  timing?: { started: number; received: number }
) {
  const visit = useMemo(() => (enabled ? { key, start: performance.now() } : null), [enabled, key]);
  const observed = useRef<typeof visit>(null);
  const reported = useRef<typeof visit>(null);
  useLayoutEffect(() => {
    if (!visit || visit === reported.current) return;
    const source = observed.current === visit ? 'waited' : 'cached';
    observed.current = visit;
    if (!ready) return;
    reported.current = visit;
    const committed = performance.now();
    const duration = committed - visit.start;
    if (source === 'waited' && timing) {
      recordDashboardReady(resource, mode, source, duration, {
        fetchMs: timing.received - timing.started,
        renderMs: committed - timing.received,
      });
    } else {
      recordDashboardReady(resource, mode, source, duration);
    }
  }, [visit, ready, resource, mode, timing]);
}
