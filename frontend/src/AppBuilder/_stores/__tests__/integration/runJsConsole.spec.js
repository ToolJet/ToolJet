/**
 * What RunJS code and JavaScript transformations write with `console`, in the editor's Debugger.
 *
 * `console.log` is a builder's first debugging tool, but its output went only to the browser's developer console.
 * In the editor each call is now also a Debugger entry: the text, the level (log/info/debug, warn, error), the query
 * and line it came from (a link), and any objects it printed, for expanding. The browser console still gets the call.
 * A released app (view mode) logs nothing to the Debugger. One run writes at most MAX_CONSOLE_LOGS entries, then one
 * entry says the rest are in the browser console.
 */
import useStore from '@/AppBuilder/_stores/store';
import { seedApp, drainExposedValueBatch } from '@/test/app-builder';
import { MAX_CONSOLE_LOGS } from '@/AppBuilder/_stores/utils/queryConsole';

const MODULE_ID = 'canvas';
const state = () => useStore.getState();
const consoleLogs = () => state().debugger.logs.filter((log) => log.kind === 'console');

function seed(mode) {
  seedApp({}, { moduleId: MODULE_ID });
  state().setApp({ appId: 'app-1', appName: 'Test app', homePageId: 'page-1' });
  state().setEditorLoading(false, MODULE_ID);
  state().setCurrentMode(mode, MODULE_ID);
  state().debugger.clear();
}

function runJs(code) {
  state().dataQuery.setQueries([{ id: 'q1', name: 'runjs1', kind: 'runjs', options: { code } }], MODULE_ID);
  state().setQueryMapping(MODULE_ID);
  return state().queryPanel.executeMultilineJS(code, 'q1', false, 'edit', {}, MODULE_ID);
}

let spies;
beforeEach(() => {
  spies = ['log', 'info', 'debug', 'warn', 'error'].map((method) =>
    jest.spyOn(console, method).mockImplementation(() => {})
  );
});
afterEach(() => {
  spies.forEach((spy) => spy.mockRestore());
  drainExposedValueBatch();
});

describe('RunJS console in the editor', () => {
  beforeEach(() => seed('edit'));

  test('console.log is a Debugger entry that names the query and line', async () => {
    const result = await runJs(`const total = 42;\nconsole.log('total is', total);\nreturn total;`);

    expect(result).toEqual({ status: 'ok', data: 42 });
    const [entry] = consoleLogs();
    expect(entry).toMatchObject({
      logLevel: 'info',
      type: 'Custom Log',
      key: 'runjs1, line 2',
      description: 'total is 42',
      errorTarget: 'Console log',
      source: { kind: 'query', queryId: 'q1', fieldPath: ['options', 'code'], line: 2 },
    });
  });

  test('the browser console still gets the call', async () => {
    await runJs(`console.log('hello', 1);`);
    expect(console.log).toHaveBeenCalledWith('hello', 1);
  });

  test('console.warn is a warning and console.error an error', async () => {
    await runJs(`console.warn('careful');\nconsole.error('broken');\nconsole.info('fyi');`);
    const byText = Object.fromEntries(consoleLogs().map((log) => [log.description, log.logLevel]));
    expect(byText).toEqual({ careful: 'warning', broken: 'error', fyi: 'info' });
  });

  test('an object it printed is kept for expanding', async () => {
    await runJs(`console.log('order', { id: 7 });`);
    expect(consoleLogs()[0]).toMatchObject({ description: 'order {"id":7}', error: { values: ['order', { id: 7 }] } });
  });

  test('other console methods still work', async () => {
    const table = jest.spyOn(console, 'table').mockImplementation(() => {});
    const result = await runJs(`console.table([{ a: 1 }]);\nreturn 'done';`);
    expect(result).toEqual({ status: 'ok', data: 'done' });
    expect(table).toHaveBeenCalledWith([{ a: 1 }]);
    table.mockRestore();
  });

  test('a run that logs in a loop writes a capped number of entries, then says the rest were left out', async () => {
    await runJs(`for (let i = 0; i < ${MAX_CONSOLE_LOGS + 50}; i++) console.log(i);`);
    const logs = consoleLogs();
    expect(logs).toHaveLength(MAX_CONSOLE_LOGS + 1);
    expect(logs[0]).toMatchObject({ logLevel: 'warning' });
    expect(logs[0].description).toMatch(/browser console/);
    expect(console.log).toHaveBeenCalledTimes(MAX_CONSOLE_LOGS + 50);
  });
});

describe('RunJS console in a released app', () => {
  beforeEach(() => seed('view'));

  test('logs nothing to the Debugger, only to the browser console', async () => {
    await runJs(`console.log('hello');`);
    expect(consoleLogs()).toEqual([]);
    expect(console.log).toHaveBeenCalledWith('hello');
  });
});

describe('JavaScript transformation console in the editor', () => {
  beforeEach(() => seed('edit'));

  test('console.log names the transformation and its line', async () => {
    const query = { id: 'q2', name: 'getUsers', kind: 'restapi' };
    const result = await state().queryPanel.runTransformation(
      [1, 2],
      `console.log('rows', data.length);\nreturn data.length;`,
      'javascript',
      query,
      'edit',
      MODULE_ID
    );

    expect(result).toBe(2);
    expect(consoleLogs()[0]).toMatchObject({
      logLevel: 'info',
      key: 'getUsers, transformation, line 1',
      description: 'rows 2',
      source: { kind: 'query', queryId: 'q2', fieldPath: ['options', 'transformation'], line: 1 },
    });
  });
});
