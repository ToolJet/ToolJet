import useStore from '@/AppBuilder/_stores/store';
import { seedApp } from '@/test/app-builder/seed';
import { notesFor } from '../../notes';
import { buildFieldContext } from '../../fieldContext';
import { walkReferences } from '../../references';

test('tracks execution independently of results and reports a query that has never run', () => {
  seedApp({});
  const store = useStore.getState();
  store.dataQuery.setQueries([{ id: 'orders', name: 'getOrders', kind: 'runjs', options: {}, data_source_id: null }]);
  store.setQueryMapping();
  store.initialiseResolvedQuery(['orders']);
  const context = buildFieldContext({ mode: 'binding' });
  const [ref] = walkReferences('{{queries.getOrders.data}}', 'binding');
  expect(store.hasQueryRun('orders')).toBe(false);
  expect(notesFor(ref, 1, context)).toMatchObject([{ id: 'query-not-run-yet', text: 'Empty until the query runs' }]);
  store.markQueryRun('orders');
  expect(store.hasQueryRun('orders')).toBe(true);
  store.setResolvedQuery('orders', { isLoading: false, data: [], rawData: [] });
  expect(store.hasQueryRun('orders')).toBe(true);
  expect(store.getResolvedState().queries.getOrders).not.toHaveProperty('queryRunMarks');
  store.initialiseResolvedQuery(['orders']);
  expect(store.hasQueryRun('orders')).toBe(false);
});
