import '@/test/setupMsw';
import React, { useState } from 'react';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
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

const editorElement = (options, optionsChanged, dataSourceId = 'ds-1') => (
  <ModuleProvider moduleId="canvas" isModuleMode={false}>
    <Mcp
      options={options}
      optionsChanged={optionsChanged}
      selectedDataSource={{ id: dataSourceId, kind: 'mcp' }}
      currentEnvironment={{ id: 'env-1' }}
      darkMode={false}
      surface="bottom"
    />
  </ModuleProvider>
);

const renderEditor = (options = {}) => {
  const optionsChanged = jest.fn();
  render(editorElement(options, optionsChanged));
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
  server.use(listTools({ status: 'failed' }));
  renderEditor();
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not list the tools');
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

editorTest('re-selecting the current tool keeps its arguments', async () => {
  server.use(listTools({ status: 'ok', data: TOOLS }));
  const optionsChanged = renderEditor({ savedTool: savedCopy(TOOLS[0]), arguments: { amount: '5' } });
  await userEvent.click(await screen.findByRole('combobox', { name: 'Tool' }));
  const option = await screen.findAllByText('Create invoice');
  await userEvent.click(option.at(-1));
  expect(optionsChanged).not.toHaveBeenCalled();
});

editorTest('the picker is labelled Tool', async () => {
  server.use(listTools({ status: 'ok', data: TOOLS }));
  renderEditor();
  expect(await screen.findByRole('combobox', { name: 'Tool' })).toBeInTheDocument();
});

editorTest('marks required arguments with an asterisk', async () => {
  server.use(listTools({ status: 'ok', data: TOOLS }));
  renderEditor({ savedTool: savedCopy(TOOLS[0]) });
  const amount = (await screen.findByText('amount')).closest('label');
  const paid = screen.getByText('paid').closest('label');
  expect(amount.querySelector('.mcp-query-editor__required')).toHaveTextContent('*');
  expect(paid.querySelector('.mcp-query-editor__required')).toBeNull();
});

editorTest('only the latest tool list is shown when the data source changes mid-request', async () => {
  const lists = { 'ds-1': [{ name: 'old_tool', title: 'Old tool', inputSchema: { type: 'object' } }], 'ds-2': TOOLS };
  server.use(
    http.post(INVOKE, async ({ params }) => {
      if (params.id === 'ds-1') await delay(150);
      return HttpResponse.json({ status: 'ok', data: lists[params.id] });
    })
  );
  const optionsChanged = jest.fn();
  const { rerender } = render(editorElement({}, optionsChanged, 'ds-1'));
  rerender(editorElement({}, optionsChanged, 'ds-2'));
  await userEvent.click(await screen.findByText('Select a tool'));
  expect(await screen.findByText('Create invoice')).toBeInTheDocument();
  await act(() => new Promise((resolve) => setTimeout(resolve, 250)));
  expect(screen.getByText('Create invoice')).toBeInTheDocument();
  expect(screen.queryByText('Old tool')).not.toBeInTheDocument();
});

editorTest(
  'typing a new argument value and leaving the field writes it; leaving it untouched writes nothing',
  async () => {
    server.use(listTools({ status: 'ok', data: TOOLS }));
    const optionsChanged = renderEditor({ savedTool: savedCopy(TOOLS[0]), arguments: { paid: 'true' } });
    const [amountField] = await screen.findAllByRole('textbox');
    await userEvent.click(amountField);
    await userEvent.tab();
    expect(optionsChanged).not.toHaveBeenCalled();

    await userEvent.click(amountField);
    await userEvent.keyboard('7');
    await userEvent.tab();
    await waitFor(() => expect(optionsChanged).toHaveBeenCalled());
    expect(optionsChanged.mock.calls.at(-1)[0]).toEqual({
      savedTool: savedCopy(TOOLS[0]),
      arguments: { paid: 'true', amount: '7' },
    });
  }
);

const JSON_TOOL = {
  name: 'search',
  description: 'Searches',
  inputSchema: { type: 'object', properties: { filters: { type: 'object' } } },
};

editorTest('an object argument is a multi-line editor and typing into it writes the text', async () => {
  server.use(listTools({ status: 'ok', data: [JSON_TOOL] }));
  const optionsChanged = renderEditor({ savedTool: savedCopy(JSON_TOOL), arguments: {} });
  await screen.findByText('filters');
  expect(document.querySelector('.codehinter-multi-line-input')).not.toBeNull();
  const [field] = await screen.findAllByRole('textbox');
  await userEvent.click(field);
  await userEvent.keyboard('7');
  await userEvent.tab();
  await waitFor(() => expect(optionsChanged).toHaveBeenCalled());
  expect(optionsChanged.mock.calls.at(-1)[0].arguments).toEqual({ filters: '7' });
});

editorTest('the previous server tools are gone when the new data source fails to list', async () => {
  server.use(
    http.post(INVOKE, ({ params }) =>
      HttpResponse.json(
        params.id === 'ds-1' ? { status: 'ok', data: TOOLS } : { status: 'failed', errorMessage: 'ds-2 is down' }
      )
    )
  );
  const optionsChanged = jest.fn();
  const { rerender } = render(editorElement({}, optionsChanged, 'ds-1'));
  await userEvent.click(await screen.findByText('Select a tool'));
  expect(await screen.findByText('Create invoice')).toBeInTheDocument();
  await userEvent.keyboard('{Escape}');
  rerender(editorElement({}, optionsChanged, 'ds-2'));
  expect(await screen.findByText('ds-2 is down')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('combobox', { name: 'Tool' }));
  expect(screen.queryByText('Create invoice')).not.toBeInTheDocument();
  expect(screen.queryByText('ping')).not.toBeInTheDocument();
});

editorTest('refresh keeps an argument edited while the list was loading', async () => {
  const updated = { ...TOOLS[0], description: 'Creates an invoice in the ledger' };
  server.use(
    http.post(INVOKE, async () => {
      await delay(300);
      return HttpResponse.json({ status: 'ok', data: [updated, TOOLS[1]] });
    })
  );
  const writes = [];
  const Harness = () => {
    const [options, setOptions] = useState({ savedTool: savedCopy(TOOLS[0]), arguments: { amount: '5' } });
    return editorElement(
      options,
      (next) => {
        writes.push(next);
        setOptions(next);
      },
      'ds-1'
    );
  };
  render(<Harness />);
  const refresh = await screen.findByRole('button', { name: 'Refresh tool' });
  await waitFor(() => expect(refresh).not.toBeDisabled());
  await userEvent.click(refresh);
  await waitFor(() => expect(refresh).toBeDisabled());
  const [amountField] = screen.getAllByRole('textbox');
  await userEvent.click(amountField);
  await userEvent.keyboard('9');
  await userEvent.tab();
  await waitFor(() => expect(writes.length).toBeGreaterThan(0));
  expect(await screen.findByText('Tool updated.')).toBeInTheDocument();
  expect(writes.at(-1).arguments).toEqual({ amount: '95' });
  expect(decodeSavedTool(writes.at(-1).savedTool)).toMatchObject({ description: updated.description });
});

editorTest('a saved copy whose description and title are not text does not crash the editor', async () => {
  server.use(listTools({ status: 'ok', data: TOOLS }));
  renderEditor({
    savedTool: savedCopy({ ...TOOLS[0], title: { a: 1 }, description: { b: 2 } }),
    arguments: {},
  });
  expect(await screen.findByText('amount')).toBeInTheDocument();
  expect(screen.getByText('create_invoice')).toBeInTheDocument();
});
