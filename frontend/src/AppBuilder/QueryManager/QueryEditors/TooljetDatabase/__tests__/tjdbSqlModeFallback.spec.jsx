// ToolJet Database Mode dropdown for queries saved without activeTab; the rule is in frontend/AGENTS.md (Events and queries).
import React from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import { EditorView } from '@codemirror/view';
import { AppBuilderTestSession, buildQuery } from '@/test/app-builder';
import ToolJetDbOperations from '@/AppBuilder/QueryManager/QueryEditors/TooljetDatabase/ToolJetDbOperations';

// Icon adapter only (external package): the shared lucide mock crashes any ui/Button with an icon.
jest.mock('lucide-react/dynamic.mjs', () => ({ __esModule: true, DynamicIcon: () => null, iconNames: [] }));

const SQL = 'SELECT id, title FROM tasks LIMIT 50';
const sqlQuery = (extra = {}) => ({ operation: 'sql_execution', sql_execution: { sqlQuery: SQL }, ...extra });

let session;
const originalPublicConfig = window.public_config;

beforeEach(() => {
  session = new AppBuilderTestSession({
    scenario: {
      surface: 'app-editor',
      capabilities: {
        observers: true,
        geometry: { textRange: true },
        network: [
          {
            method: 'get',
            url: 'http://localhost:3000/api/tooljet-db/organizations/:organizationId/tables',
            json: { result: [] },
          },
        ],
      },
    },
  });
});
afterEach(() => {
  window.public_config = originalPublicConfig;
});

async function openEditor(options) {
  await session.store.act((state) => {
    state.dataQuery.setQueries([buildQuery({ id: 'q-tjdb', name: 'tjdbQuery', kind: 'tooljetdb', options })], 'canvas');
    state.queryPanel.setSelectedQuery('q-tjdb');
  });
  const optionchanged = jest.fn();
  const optionsChanged = jest.fn();
  session.render(
    <ToolJetDbOperations options={options} optionchanged={optionchanged} optionsChanged={optionsChanged} />
  );
  return { optionchanged, optionsChanged };
}

const modePicker = () => within(document.querySelector('[data-cy="tooljetdb-mode-dropdown"]'));
const sqlSection = () => document.querySelector('[data-cy="tooljetdb-sql-mode-section"]');

test('[TJDB-MODE-001] a SQL query saved without activeTab opens in SQL mode with its SQL, and opening writes nothing', async () => {
  const { optionchanged, optionsChanged } = await openEditor(sqlQuery());

  const sqlBox = await screen.findByRole('textbox');
  expect(sqlBox).toHaveTextContent(SQL);
  expect(sqlBox).toHaveAttribute('contenteditable', 'true');
  expect(modePicker().getByText('SQL mode')).toBeInTheDocument();
  expect(screen.queryByText('Table name')).not.toBeInTheDocument();
  expect(optionchanged).not.toHaveBeenCalled();
  expect(optionsChanged).not.toHaveBeenCalled();
});

test.each([
  ['a GUI operation', { operation: 'list_rows', list_rows: {} }],
  ['no operation', { sql_execution: { sqlQuery: SQL } }],
  ['a SQL operation without SQL', { operation: 'sql_execution' }],
  ['a SQL operation with an empty sql_execution', { operation: 'sql_execution', sql_execution: {} }],
  ['a bound operation', { operation: "{{'sql_execution'}}", sql_execution: { sqlQuery: SQL } }],
])(
  '[TJDB-MODE-002] a query saved without activeTab and with %s opens in GUI mode as before',
  async (_label, options) => {
    await openEditor(options);

    expect(await screen.findByText('Table name')).toBeInTheDocument();
    expect(modePicker().getByText('GUI mode')).toBeInTheDocument();
    expect(sqlSection()).toBeNull();
  }
);

test('[TJDB-MODE-003] a saved activeTab wins over the operation, either way', async () => {
  await openEditor(sqlQuery({ activeTab: 'GUI mode' }));
  expect(await screen.findByText('Table name')).toBeInTheDocument();
  expect(sqlSection()).toBeNull();

  session.render(<div />);
  await openEditor({ activeTab: 'SQL mode', operation: 'list_rows', sql_execution: { sqlQuery: SQL } });
  expect(await screen.findByRole('textbox')).toHaveTextContent(SQL);
  expect(screen.queryByText('Table name')).not.toBeInTheDocument();
});

test('[TJDB-MODE-004] where SQL mode is disabled, a SQL query saved without activeTab still opens in GUI mode', async () => {
  window.public_config = { ...originalPublicConfig, TJDB_SQL_MODE_DISABLE: 'true' };
  await openEditor(sqlQuery());

  expect(await screen.findByText('Table name')).toBeInTheDocument();
  expect(sqlSection()).toBeNull();
});

test('[TJDB-MODE-010] where SQL mode is disabled, a query saved in SQL mode shows its SQL and can move to GUI mode', async () => {
  window.public_config = { ...originalPublicConfig, TJDB_SQL_MODE_DISABLE: 'true' };
  const { optionsChanged } = await openEditor(sqlQuery({ activeTab: 'SQL mode' }));
  expect(await screen.findByRole('textbox')).toHaveTextContent(SQL);

  await session.user.click(modePicker().getByText('SQL mode'));
  await session.user.click(await screen.findByText('GUI mode'));

  await waitFor(() =>
    expect(optionsChanged).toHaveBeenCalledWith({
      activeTab: 'GUI mode',
      operation: '',
      prev_operation_selected: 'sql_execution',
    })
  );
  expect(await screen.findByText('Table name')).toBeInTheDocument();
  expect(document.querySelector('[data-cy="tooljetdb-mode-dropdown"]')).toBeNull();
});

test('[TJDB-MODE-005] in a frozen version the SQL box is read-only but can still be focused to copy', async () => {
  await session.store.act('setIsEditorFreezed', true);
  await openEditor(sqlQuery());

  const sqlBox = await screen.findByRole('textbox');
  expect(sqlBox).toHaveAttribute('aria-readonly', 'true');
  expect(sqlBox).toHaveAttribute('contenteditable', 'true');
});

test('[TJDB-MODE-007] an empty saved SQL opens in SQL mode as an empty box', async () => {
  await openEditor(sqlQuery({ sql_execution: { sqlQuery: '' } }));

  expect(await screen.findByRole('textbox')).toHaveTextContent('');
  expect(modePicker().getByText('SQL mode')).toBeInTheDocument();
});

test('[TJDB-MODE-008] leaving the SQL box saves only an edit, and keeps the other sql_execution fields', async () => {
  const { optionchanged } = await openEditor(sqlQuery({ sql_execution: { sqlQuery: SQL, clientMetadata: 'keep me' } }));
  const sqlBox = await screen.findByRole('textbox');

  await session.user.click(sqlBox);
  await session.user.click(modePicker().getByText('SQL mode'));
  expect(optionchanged).not.toHaveBeenCalled();

  await session.user.click(sqlBox);
  const view = EditorView.findFromDOM(sqlBox);
  view.dispatch({ changes: { from: view.state.doc.length, insert: ' OFFSET 10' } });
  await session.user.click(modePicker().getByText('SQL mode'));
  expect(optionchanged).toHaveBeenCalledWith('sql_execution', {
    sqlQuery: `${SQL} OFFSET 10`,
    clientMetadata: 'keep me',
  });
});

test('[TJDB-MODE-006] switching the opened query to GUI mode saves the switch the editor always saves', async () => {
  const { optionsChanged } = await openEditor(sqlQuery());
  await screen.findByRole('textbox');

  await session.user.click(modePicker().getByText('SQL mode'));
  await session.user.click(await screen.findByText('GUI mode'));

  await waitFor(() =>
    expect(optionsChanged).toHaveBeenCalledWith({
      activeTab: 'GUI mode',
      operation: '',
      prev_operation_selected: 'sql_execution',
    })
  );
  expect(await screen.findByText('Table name')).toBeInTheDocument();
});

test('[TJDB-MODE-009] switching to GUI mode restores the operation saved before SQL mode', async () => {
  const { optionsChanged } = await openEditor(
    sqlQuery({ prev_operation_selected: 'list_rows', list_rows: { limit: 25 } })
  );
  await screen.findByRole('textbox');

  await session.user.click(modePicker().getByText('SQL mode'));
  await session.user.click(await screen.findByText('GUI mode'));

  await waitFor(() =>
    expect(optionsChanged).toHaveBeenCalledWith({
      activeTab: 'GUI mode',
      operation: 'list_rows',
      prev_operation_selected: 'sql_execution',
    })
  );
});
