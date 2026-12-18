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

// Break this catches: a Note names the wrong step, or a query field treats another page's component as missing.
test('names the empty step and explains a component on another page in a query field', () => {
  seedApp({});
  const store = useStore.getState();
  store.setPages([
    { id: 'first', name: 'Page 1', handle: 'first', components: {} },
    {
      id: 'second',
      name: 'Page 2',
      handle: 'second',
      components: { modal: { component: { name: 'modal1', component: 'ModalV2' } } },
    },
  ]);
  store.setCurrentPageId('first');
  store.setComponentNameIdMapping();
  const context = buildFieldContext({ mode: 'binding', queryManager: true });
  const [modal] = walkReferences('{{components.modal1.show}}', 'binding');
  expect(notesFor(modal, 0, context)).toEqual([
    {
      id: 'component-on-other-page',
      text: 'modal1 is on the Page 2 page',
      help: 'It is empty while you are on this page.',
    },
  ]);
  const [missing] = walkReferences('{{page.variables.total.amount}}', 'binding');
  expect(notesFor(missing, 2, context, { page: { variables: {} } })).toEqual([
    { id: 'empty-right-now', text: 'Empty because variables is empty right now' },
  ]);
});
