/**
 * ToolJet Database's Mode dropdown follows the saved activeTab. A query saved without one (by the API or an older
 * client) still runs its operation, so the editor opens it in the mode that runs: SQL for operation "sql_execution",
 * GUI otherwise. A saved activeTab always wins, and opening a query saves nothing.
 */
import '@/test/setupMsw';
import React from 'react';
import { act, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import useStore from '@/AppBuilder/_stores/store';
import ToolJetDbOperations from '@/AppBuilder/QueryManager/QueryEditors/TooljetDatabase/ToolJetDbOperations';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import { buildQuery } from '@/test/app-builder';
import { createAppBuilderControls } from '@/test/app-builder/controls';
import { render } from '@/test/test-utils';

// Icon adapter only (external package): the shared lucide mock crashes any ui/Button with an icon.
jest.mock('lucide-react/dynamic.mjs', () => ({ __esModule: true, DynamicIcon: () => null, iconNames: [] }));

const controls = createAppBuilderControls();
const SQL = 'SELECT id, title FROM tasks LIMIT 50';

beforeEach(() => {
  controls.observers.install();
  server.use(
    http.get('http://localhost:3000/api/tooljet-db/organizations/:organizationId/tables', () =>
      HttpResponse.json({ result: [] })
    )
  );
});
afterEach(() => controls.restore());

function renderEditor(options) {
  act(() => {
    useStore.setState((state) => {
      state.dataQuery.queries.modules.canvas = [
        buildQuery({ id: 'q-tjdb', name: 'tjdbQuery', kind: 'tooljetdb', options }),
      ];
    });
    useStore.getState().queryPanel.setSelectedQuery('q-tjdb');
  });
  const optionchanged = jest.fn();
  const optionsChanged = jest.fn();
  const view = render(
    <ModuleProvider moduleId="canvas" isModuleMode={false}>
      <ToolJetDbOperations options={options} optionchanged={optionchanged} optionsChanged={optionsChanged} />
    </ModuleProvider>
  );
  return { ...view, optionchanged, optionsChanged };
}

const sqlSection = () => document.querySelector('[data-cy="tooljetdb-sql-mode-section"]');

test('a SQL query saved without activeTab opens in SQL mode with its SQL, and opening saves nothing', async () => {
  const { container, optionchanged, optionsChanged } = renderEditor({
    operation: 'sql_execution',
    sql_execution: { sqlQuery: SQL },
  });

  await waitFor(() => expect(container.querySelector('.cm-editor')).toBeInTheDocument());
  expect(sqlSection()).toBeInTheDocument();
  expect(container.querySelector('.cm-content')).toHaveTextContent(SQL);
  expect(screen.queryByText('Table name')).not.toBeInTheDocument();
  expect(optionsChanged).not.toHaveBeenCalled();
  expect(optionchanged).not.toHaveBeenCalledWith('activeTab', expect.anything());
});

test('a GUI query saved without activeTab still opens in GUI mode', async () => {
  renderEditor({ operation: 'list_rows', list_rows: {} });

  expect(await screen.findByText('Table name')).toBeInTheDocument();
  expect(sqlSection()).toBeNull();
});

test('a saved activeTab wins over the operation', async () => {
  renderEditor({ activeTab: 'GUI mode', operation: 'sql_execution', sql_execution: { sqlQuery: SQL } });

  expect(await screen.findByText('Table name')).toBeInTheDocument();
  expect(sqlSection()).toBeNull();
});
