/**
 * Every Debugger log names the place it came from (`log.source`), so a click in the Debugger can open
 * that place: the component field a value failed validation in, the query (and the line of its code
 * or transformation) that failed or logged, or the event handler whose action failed.
 *
 * Sources hold ids, not names: a rename between the log and the click must not break the jump.
 *
 * NO MOCKS: the real store, runQuery, RunJS and the event runner. Only REST runs go through MSW.
 */
import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import useStore from '@/AppBuilder/_stores/store';
import { seedApp, componentDefinition, binding, drainExposedValueBatch } from '@/test/app-builder';
import { codeSource } from '@/AppBuilder/_stores/utils/logSource';

const s = () => useStore.getState();
const drain = () => new Promise((resolve) => setTimeout(resolve, 0));
const logs = () => s().debugger.logs;

function seed(queries = []) {
  s().dataQuery.setQueries(queries, 'canvas');
  s().setQueryMapping('canvas');
  seedApp({
    c1: componentDefinition('c1', 'textinput1', 'TextInput'),
    c2: componentDefinition('c2', 'text1', 'Text', { text: binding('{{components.textinput1.value}}') }),
  });
  s().setApp({ appId: 'app-1', appName: 'Test app', homePageId: 'page-1' });
  s().setEditorLoading(false, 'canvas');
  s().setCurrentMode('edit', 'canvas');
  s().initialiseResolvedQuery(
    queries.map((query) => query.id),
    'canvas'
  );
  s().debugger.clear();
}

const runjs = (id, name, options) => ({ id, name, kind: 'runjs', options });
const run = (id, name) => s().queryPanel.runQuery(id, name, undefined, 'edit');

afterEach(() => drainExposedValueBatch());

describe('component logs', () => {
  test('a value that fails validation names the component and the field it is bound in', async () => {
    seed();
    s().setExposedValue('c1', 'value', { a: 1 });
    await Promise.resolve();

    const log = logs().find((entry) => entry.componentId === 'c2');
    expect(log.source).toEqual({ kind: 'component', componentId: 'c2', fieldPath: ['properties', 'text'] });
  });

  test('a saved value that fails validation on load names its field too', () => {
    seed();
    s().debugger.validateComponents({
      c2: { properties: { text: { a: 1 } }, styles: {}, general: {}, generalStyles: {} },
    });

    const log = logs().find((entry) => entry.componentId === 'c2');
    expect(log.source).toEqual({ kind: 'component', componentId: 'c2', fieldPath: ['properties', 'text'] });
  });
});

describe('query logs', () => {
  test('a successful run names the query by id', async () => {
    seed([runjs('q-js', 'jsQuery', { code: 'return 1;' })]);
    await run('q-js', 'jsQuery');

    const log = logs().find((entry) => entry.logLevel === 'success' && entry.type === 'query');
    expect(log.source).toEqual({ kind: 'query', queryId: 'q-js' });
  });

  test('a failed REST run names the query by id, with no line', async () => {
    server.use(
      http.post('*/data-queries/:queryId/run', () =>
        HttpResponse.json({ status: 'failed', message: 'Query could not be completed', description: 'Down', data: {} })
      )
    );
    seed([{ id: 'q-rest', name: 'restQuery', kind: 'restapi', options: { url: 'https://example.test' } }]);
    await run('q-rest', 'restQuery');

    const log = logs().find((entry) => entry.logLevel === 'error' && entry.type === 'query');
    expect(log.source).toEqual({ kind: 'query', queryId: 'q-rest' });
  });

  test('a RunJS error names the line of the code it was thrown on', async () => {
    seed([runjs('q-js', 'jsQuery', { code: 'const a = 1;\nnotDefined();\nreturn a;' })]);
    await run('q-js', 'jsQuery');

    const log = logs().find((entry) => entry.logLevel === 'error' && entry.type === 'query');
    expect(log.source).toEqual({ kind: 'query', queryId: 'q-js', fieldPath: ['options', 'code'], line: 2 });
  });

  test('a transformation error names the line of the transformation', async () => {
    seed([
      runjs('q-js', 'jsQuery', {
        code: 'return [1];',
        enableTransformation: true,
        transformationLanguage: 'javascript',
        transformation: 'const x = 1;\nreturn data.nope.deep;',
      }),
    ]);
    await run('q-js', 'jsQuery');

    const log = logs().find((entry) => entry.type === 'transformation');
    expect(log.source).toEqual({
      kind: 'query',
      queryId: 'q-js',
      fieldPath: ['options', 'transformation'],
      line: 2,
    });
  });

  test('actions.logError in RunJS names the line that called it', async () => {
    seed([runjs('q-js', 'jsQuery', { code: 'const a = 1;\nactions.logError("bad row");\nreturn a;' })]);
    await run('q-js', 'jsQuery');
    await drain();

    const log = logs().find((entry) => entry.type === 'Custom Log');
    expect(log.source).toEqual({ kind: 'query', queryId: 'q-js', fieldPath: ['options', 'code'], line: 2 });
  });
});

describe('event logs', () => {
  test('a failed action names the event handler and the component that owns it', async () => {
    seed();
    s().eventsSlice.setEvents(
      [
        {
          id: 'evt-1',
          index: 0,
          sourceId: 'c1',
          name: 'evt-1',
          target: 'component',
          event: { eventId: 'onClick', actionId: 'run-query' },
        },
      ],
      'canvas'
    );
    // run-query rejects with the error after logging it; fireEvent doesn't wait for its handlers.
    const events = s().eventsSlice.getModuleEvents('canvas');
    await s()
      .eventsSlice.executeActionsForEventId('onClick', events, 'edit', {}, 'canvas')
      .catch(() => {});
    await drain();

    const log = logs().find((entry) => entry.type === 'run_query');
    expect(log.source).toEqual({ kind: 'event', eventId: 'evt-1', ownerId: 'c1' });
  });
});

describe('Code mode sources', () => {
  test('name a file of the app and, when known, its line and column', () => {
    expect(codeSource('frontend/src/App/Orders.tsx', 42, 7)).toEqual({
      kind: 'code',
      path: 'frontend/src/App/Orders.tsx',
      line: 42,
      column: 7,
    });
    expect(codeSource('frontend/src/App/Orders.tsx', 0, 7)).toEqual({
      kind: 'code',
      path: 'frontend/src/App/Orders.tsx',
    });
    expect(codeSource('frontend/src/App/Orders.tsx', 3, -1)).toEqual({
      kind: 'code',
      path: 'frontend/src/App/Orders.tsx',
      line: 3,
    });
    expect(codeSource('', 1, 1)).toBeUndefined();
  });
});
