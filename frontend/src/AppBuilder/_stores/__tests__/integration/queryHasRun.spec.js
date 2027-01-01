/**
 * The has-run marker tells "never ran" from "ran and came back empty". A real run sets it as the run
 * starts; a preview never does; a reset keeps it; loading the app's queries again clears it.
 * NO MOCKS: the real store, runQuery and previewQuery, with the endpoints answered through MSW.
 */
import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import useStore from '@/AppBuilder/_stores/store';
import { resetAllStores } from '@/AppBuilder/_stores/utils';
import { seedApp } from '@/test/app-builder';

const s = () => useStore.getState();
const query = { id: 'q1', name: 'query1', kind: 'restapi', options: { url: 'https://example.test' } };

beforeEach(() => {
  s().dataQuery.setQueries([query], 'canvas');
  s().setQueryMapping('canvas');
  seedApp({});
  s().setApp({ appId: 'app-1', appName: 'Test app', homePageId: 'page-1' });
  s().setEditorLoading(false, 'canvas');
  s().setCurrentMode('view', 'canvas');
  s().initialiseResolvedQuery([query.id], 'canvas');
});
afterEach(() => resetAllStores());

// Break this catches: the marker waits for the response, or a reset or an empty result clears it.
test('a run marks the query as it starts, and a reset keeps the mark', async () => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  server.use(http.post('*/data-queries/:queryId/run', async () => HttpResponse.json(await held)));
  expect(s().hasQueryRun('q1')).toBe(false);

  const finished = s().queryPanel.runQuery('q1', 'query1', undefined, 'view');
  expect(s().hasQueryRun('q1')).toBe(true);
  release({ status: 'ok', data: [] });
  await finished;

  s().queryPanel.resetQuery('q1');
  expect(s().hasQueryRun('q1')).toBe(true);
  expect(s().getResolvedState().queries.query1).not.toHaveProperty('queryRunMarks');

  s().initialiseResolvedQuery([query.id], 'canvas');
  expect(s().hasQueryRun('q1')).toBe(false);
});

// Break this catches: the query panel's Preview button counts as a run.
test('a preview leaves the query unmarked', async () => {
  const requested = jest.fn();
  server.use(
    http.post('*/data-queries/:queryId/versions/:versionId/preview', () => {
      requested();
      return HttpResponse.json({ status: 'ok', data: [{ id: 1 }] });
    })
  );
  await s().queryPanel.previewQuery(query, false, undefined, 'canvas');
  expect(requested).toHaveBeenCalledTimes(1);
  expect(s().hasQueryRun('q1')).toBe(false);
});
