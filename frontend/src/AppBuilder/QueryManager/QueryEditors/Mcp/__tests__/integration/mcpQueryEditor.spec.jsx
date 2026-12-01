import '@/test/setupMsw';
import React from 'react';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import useStore from '@/AppBuilder/_stores/store';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import { buildQuery } from '@/test/app-builder';
import { createAppBuilderControls } from '@/test/app-builder/controls';
import { render, userEvent } from '@/test/test-utils';
import { allSources } from '../../../index';
import { Mcp } from '../../Mcp';
import { decodeSavedTool, encodeSavedTool } from '../../mcpTool';

const INVOKE = 'http://localhost:3000/api/data-sources/:id/invoke';
const controls = createAppBuilderControls();
const TOOLS = [
  {
    name: 'create_invoice',
    title: 'Create invoice',
    description: 'Creates an invoice',
    inputSchema: {
      type: 'object',
      properties: { amount: { type: 'number', description: 'In cents' }, paid: { type: 'boolean' } },
      required: ['amount'],
    },
  },
  { name: 'ping', description: 'Checks the server', inputSchema: { type: 'object' } },
];
const listTools = (body) => http.post(INVOKE, () => HttpResponse.json(body));

const renderEditor = (options = {}) => {
  const optionsChanged = jest.fn();
  render(
    <ModuleProvider moduleId="canvas" isModuleMode={false}>
      <Mcp
        options={options}
        optionsChanged={optionsChanged}
        selectedDataSource={{ id: 'ds-1', kind: 'mcp' }}
        currentEnvironment={{ id: 'env-1' }}
        darkMode={false}
        surface="bottom"
      />
    </ModuleProvider>
  );
  return optionsChanged;
};

beforeEach(() => {
  controls.observers.install();
  controls.geometry.textRange();
  act(() => {
    useStore.setState((state) => {
      state.dataQuery.queries.modules.canvas = [buildQuery({ id: 'q-mcp', name: 'mcpQuery', kind: 'mcp' })];
    });
    useStore.getState().queryPanel.setSelectedQuery('q-mcp');
  });
});
afterEach(() => controls.restore());

// The shared teardown resets the zustand stores before Testing Library unmounts, which would update the still
// mounted CodeHinter outside act(). Unmount first.
const editorTest = (name, run) =>
  test(name, async () => {
    try {
      await run();
    } finally {
      cleanup();
    }
  });

test('registers the editor for the mcp kind', () => {
  expect(allSources.Mcp).toBe(Mcp);
});

editorTest('lists the tools through the invoke endpoint for the current environment', async () => {
  let request;
  server.use(
    http.post(INVOKE, async ({ request: req, params }) => {
      request = { id: params.id, body: await req.json() };
      return HttpResponse.json({ status: 'ok', data: TOOLS });
    })
  );
  renderEditor();
  await userEvent.click(await screen.findByText('Select a tool'));
  expect(await screen.findByText('Create invoice')).toBeInTheDocument();
  expect(screen.getByText('ping')).toBeInTheDocument();
  expect(request).toEqual({ id: 'ds-1', body: { method: 'listTools', environmentId: 'env-1' } });
});

editorTest('picking a tool saves an encoded copy and resets the arguments', async () => {
  server.use(listTools({ status: 'ok', data: TOOLS }));
  const optionsChanged = renderEditor({ arguments: { old: 'x' } });
  await userEvent.click(await screen.findByText('Select a tool'));
  await userEvent.click(await screen.findByText('Create invoice'));

  const written = optionsChanged.mock.calls.at(-1)[0];
  expect(written.arguments).toEqual({});
  expect(written.savedTool).not.toContain('{');
  expect(decodeSavedTool(written.savedTool)).toMatchObject({ ...TOOLS[0], savedAt: expect.any(String) });
});

editorTest('shows the saved tool, its description and one field per argument', async () => {
  server.use(listTools({ status: 'ok', data: TOOLS }));
  renderEditor({ savedTool: encodeSavedTool({ ...TOOLS[0], savedAt: '2026-12-01T00:00:00.000Z' }), arguments: {} });
  expect(await screen.findByText('Creates an invoice')).toBeInTheDocument();
  expect(screen.getByText('amount')).toBeInTheDocument();
  expect(screen.getByText('In cents')).toBeInTheDocument();
  expect(screen.getByText('paid')).toBeInTheDocument();
});

editorTest('says so when the tool takes no arguments', async () => {
  server.use(listTools({ status: 'ok', data: TOOLS }));
  renderEditor({ savedTool: encodeSavedTool({ ...TOOLS[1], savedAt: '2026-12-01T00:00:00.000Z' }) });
  expect(await screen.findByText('This tool takes no arguments.')).toBeInTheDocument();
});

editorTest('keeps showing the saved tool when listing fails, with the error next to the picker', async () => {
  server.use(
    listTools({ status: 'failed', errorMessage: "Couldn't reach the MCP server at mcp.example.com (ECONNREFUSED)" })
  );
  renderEditor({ savedTool: encodeSavedTool({ ...TOOLS[0], savedAt: '2026-12-01T00:00:00.000Z' }) });
  expect(await screen.findByRole('alert')).toHaveTextContent(
    "Couldn't reach the MCP server at mcp.example.com (ECONNREFUSED)"
  );
  expect(screen.getByText('Create invoice')).toBeInTheDocument();
  expect(screen.getByText('amount')).toBeInTheDocument();
});

editorTest('shows a fallback message when the request itself fails', async () => {
  server.use(http.post(INVOKE, () => HttpResponse.json({}, { status: 500 })));
  renderEditor();
  await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
});

const savedCopy = (tool) => encodeSavedTool({ ...tool, savedAt: '2026-12-01T00:00:00.000Z' });

editorTest('refresh says the tool is up to date when nothing changed', async () => {
  server.use(listTools({ status: 'ok', data: TOOLS }));
  const optionsChanged = renderEditor({ savedTool: savedCopy(TOOLS[0]), arguments: { amount: '5' } });
  await userEvent.click(await screen.findByRole('button', { name: 'Refresh tool' }));
  expect(await screen.findByText('Tool is up to date.')).toBeInTheDocument();
  expect(optionsChanged).not.toHaveBeenCalled();
});

editorTest('refresh saves an updated tool, keeps matching values and lists removed fields', async () => {
  const updated = {
    ...TOOLS[0],
    description: 'Creates an invoice in the ledger',
    inputSchema: { type: 'object', properties: { amount: { type: 'number' }, currency: { type: 'string' } } },
  };
  server.use(listTools({ status: 'ok', data: [updated, TOOLS[1]] }));
  const optionsChanged = renderEditor({ savedTool: savedCopy(TOOLS[0]), arguments: { amount: '5', paid: 'true' } });
  await userEvent.click(await screen.findByRole('button', { name: 'Refresh tool' }));

  expect(await screen.findByText('Tool updated. Removed fields: paid.')).toBeInTheDocument();
  const written = optionsChanged.mock.calls.at(-1)[0];
  expect(written.arguments).toEqual({ amount: '5' });
  expect(decodeSavedTool(written.savedTool)).toMatchObject({ ...updated, savedAt: expect.any(String) });
});

editorTest('refresh keeps the old copy and warns when the tool is gone', async () => {
  server.use(listTools({ status: 'ok', data: [TOOLS[1]] }));
  const optionsChanged = renderEditor({ savedTool: savedCopy(TOOLS[0]), arguments: { amount: '5' } });
  await userEvent.click(await screen.findByRole('button', { name: 'Refresh tool' }));
  expect(await screen.findByText("This tool isn't on the server any more. Choose another tool.")).toBeInTheDocument();
  expect(optionsChanged).not.toHaveBeenCalled();
  expect(screen.getByText('amount')).toBeInTheDocument();
});

editorTest('refresh is disabled until a tool is chosen', async () => {
  server.use(listTools({ status: 'ok', data: TOOLS }));
  renderEditor();
  expect(await screen.findByRole('button', { name: 'Refresh tool' })).toBeDisabled();
});
