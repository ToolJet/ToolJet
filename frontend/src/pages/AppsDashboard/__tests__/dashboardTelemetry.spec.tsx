import { renderHook } from '@testing-library/react';
import { useDashboardTelemetry } from '@/_hooks/useDashboardTelemetry';
import * as metrics from '@/_services/frontend-metrics.service';

afterEach(() => jest.restoreAllMocks());

test('only the first committed result counts, ignoring placeholders and background refreshes', () => {
  const record = jest.spyOn(metrics, 'recordDashboardReady').mockImplementation(() => {});
  const initial = { key: 'private', ready: false, enabled: true };
  const { rerender } = renderHook(
    ({ key, ready, enabled }) => useDashboardTelemetry(key, 'front-end', 'search', enabled, ready),
    { initialProps: initial }
  );
  expect(record).not.toHaveBeenCalled();
  rerender({ ...initial, ready: true });
  rerender(initial);
  rerender({ ...initial, ready: true });
  expect(record).toHaveBeenCalledTimes(1);
  expect(record).toHaveBeenCalledWith('front-end', 'search', 'waited', expect.any(Number));
  rerender({ ...initial, enabled: false });
  rerender({ ...initial, ready: true });
  expect(record).toHaveBeenLastCalledWith('front-end', 'search', 'cached', expect.any(Number));
  expect(record).toHaveBeenCalledTimes(2);
});

test('only successful waits split fetch and response-to-commit time', () => {
  const record = jest.spyOn(metrics, 'recordDashboardReady').mockImplementation(() => {});
  const clock = jest.spyOn(performance, 'now').mockReturnValue(10);
  const { rerender } = renderHook(
    ({ ready }) =>
      useDashboardTelemetry('private', 'data-source', 'search', true, ready, { started: 15, received: 43 }),
    { initialProps: { ready: false } }
  );
  clock.mockReturnValue(50);
  rerender({ ready: true });
  expect(record).toHaveBeenCalledWith('data-source', 'search', 'waited', 40, { fetchMs: 28, renderMs: 7 });
});
