import { useLayoutEffect, useMemo, useRef } from 'react';
import { recordDashboardReady } from '@/_services/frontend-metrics.service';
import type { TAppType } from '../helper';

// Local identity only. The key includes private search/branch data and must never leave this hook.
export function useDashboardTelemetry(
  key: string,
  resource: TAppType,
  mode: 'root' | 'search' | 'folder',
  enabled: boolean,
  ready: boolean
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
    recordDashboardReady(resource, mode, source, performance.now() - visit.start);
  }, [visit, ready, resource, mode]);
}
