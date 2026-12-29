// A query can name a table this branch doesn't have: the editor says which one, and opening it changes nothing.
import '@/test/setupMsw';
import React from 'react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { render, screen, waitFor, act, userEvent } from '@/test/test-utils';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import useStore from '@/AppBuilder/_stores/store';
import { authenticationService } from '@/_services';
import ToolJetDbOperationsEditor from '../../ToolJetDbOperations';
import { allSources } from '../../..';

const ToolJetDbOperations = ToolJetDbOperationsEditor as unknown as React.ComponentType<Record<string, unknown>>;

// jsdom has neither; the code editor in the operation forms reads them.
class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
Object.assign(window, { IntersectionObserver: NoopObserver, ResizeObserver: NoopObserver });
// Nor text layout, which the code editor measures.
Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

const LINE = '[data-cy="tooljetdb-missing-table-warning"]';
const ORDERS = { id: 'table-orders', table_name: 'orders' };
const DUMMY = { id: 'table-dummy', co_relation_id: 'co-dummy', name: 'co-dummy', is_dummy: true, used_by: [] };
const ELSEWHERE = { id: 'table-elsewhere', co_relation_id: 'co-else', name: 'invoices', is_dummy: false, used_by: [] };

const DELETED = { ...ELSEWHERE, id: 'table-deleted', co_relation_id: 'co-deleted', name: 'payments', is_deleted: true };

type ServeOptions = { missing?: object[]; missingStatus?: number; tablesStatus?: number; hold?: Promise<void> };

function serve({
  missing = [DUMMY, ELSEWHERE, DELETED],
  missingStatus = 200,
  tablesStatus = 200,
  hold,
}: ServeOptions = {}) {
  const seen = { tables: 0, missing: 0, metadata: 0 };
  server.use(
    http.get('*/tooljet-db/organizations/:organizationId/tables', async () => {
      seen.tables += 1;
      await hold;
      return tablesStatus === 200
        ? HttpResponse.json({ result: [ORDERS] })
        : HttpResponse.json({ message: 'boom' }, { status: tablesStatus });
    }),
    http.get('*/tooljet-db/organizations/:organizationId/tables/missing', () => {
      seen.missing += 1;
      return missingStatus === 200
        ? HttpResponse.json({ result: missing })
        : HttpResponse.json({ message: 'Forbidden' }, { status: missingStatus });
    }),
    http.get('*/tooljet-db/organizations/:organizationId/table/:tableName', () => {
      seen.metadata += 1;
      return HttpResponse.json({
        result: {
          columns: [{ column_name: 'id', data_type: 'integer', keytype: 'PRIMARY KEY', column_id: 'col-id' }],
          foreign_keys: [],
        },
      });
    })
  );
  return seen;
}

function renderEditor(options: Record<string, unknown>, props: Record<string, unknown> = {}) {
  const optionchanged = jest.fn();
  const optionsChanged = jest.fn();
  render(
    <ToolJetDbOperations
      options={options}
      optionchanged={optionchanged}
      optionsChanged={optionsChanged}
      darkMode={false}
      renderCopilot={() => null}
      {...props}
    />
  );
  return { optionchanged, optionsChanged };
}

// Lets every request and the effects it feeds finish.
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 100)));
const lines = () => [...document.querySelectorAll(LINE)].map((line) => line.textContent);
const firstLine = () =>
  waitFor(
    () => {
      const line = document.querySelector<HTMLElement>(LINE);
      expect(line).not.toBeNull();
      return line!;
      // A join renders several code editors: more than the default second under a loaded test run.
    },
    { timeout: 3000 }
  );

const condition = (left: string, right: string) => ({
  operator: '=',
  leftField: { table: left, columnName: 'id' },
  rightField: { table: right, columnName: 'id' },
});

const joinQuery = (base: string, joined: string) => ({
  operation: 'join_tables',
  table_id: base,
  join_table: {
    from: { name: base, type: 'Table' },
    joins: [{ id: 1, joinType: 'INNER', table: joined, conditions: { conditionsList: [condition(base, joined)] } }],
    conditions: { conditionsList: [{ operator: '=', leftField: { table: joined, columnName: 'id' } }] },
    fields: [{ name: 'id', table: base }],
  },
});

describe('TJDB query editor | missing tables', () => {
  beforeEach(() => {
    jest
      .spyOn(authenticationService, 'currentSessionValue', 'get')
      .mockReturnValue({ current_organization_id: 'org-1' } as never);
    act(() => useStore.setState({ selectedEnvironment: { id: 'env-dev', name: 'development', priority: 1 } } as never));
  });

  afterEach(() => jest.restoreAllMocks());

  it('asks to pull a table that never arrived', async () => {
    serve();
    renderEditor({ operation: 'list_rows', table_id: DUMMY.id });

    expect(await firstLine()).toHaveTextContent('Table #co-dummy is missing, pull from git to resolve this');
  });

  it('names a table that this branch does not have', async () => {
    serve();
    renderEditor({ operation: 'list_rows', table_id: ELSEWHERE.id });

    expect(await firstLine()).toHaveTextContent('Table "invoices" isn\'t on this branch, pull from git if git has it');
  });

  it.each([
    ['the answer does not list it', {}],
    ['the user may not ask', { missingStatus: 403 }],
  ])('falls back to the id when %s', async (_case, options) => {
    serve(options);
    renderEditor({ operation: 'list_rows', table_id: 'table-gone' });

    expect(await firstLine()).toHaveTextContent("Table #table-gone isn't available here");
  });

  it('says it once for a joined table named in the join, its condition and the filter', async () => {
    serve();
    renderEditor(joinQuery(ORDERS.id, DUMMY.id));

    await firstLine();
    expect(lines()).toEqual(['Table #co-dummy is missing, pull from git to resolve this']);
  });

  it('has one line per missing table of a join', async () => {
    serve();
    renderEditor(joinQuery(ELSEWHERE.id, DUMMY.id));

    await waitFor(() => expect(lines()).toHaveLength(2));
  });

  it('ignores a join left over on a query that is not a join', async () => {
    const seen = serve();
    renderEditor({ ...joinQuery(ORDERS.id, DUMMY.id), operation: 'list_rows' });
    await settle();

    expect(lines()).toEqual([]);
    expect(seen.missing).toBe(0);
  });

  it('shows nothing and asks nothing when every table is here', async () => {
    const seen = serve();
    renderEditor({ operation: 'list_rows', table_id: ORDERS.id });
    await settle();

    expect(seen.tables).toBe(1);
    expect(seen.missing).toBe(0);
    expect(lines()).toEqual([]);
  });

  it('shows nothing while the table list loads', async () => {
    let release = () => {};
    const seen = serve({ hold: new Promise<void>((resolve) => (release = resolve)) });
    renderEditor({ operation: 'list_rows', table_id: DUMMY.id });
    await settle();

    expect(lines()).toEqual([]);
    expect(seen.missing).toBe(0);
    release();
    await firstLine();
  });

  it('shows nothing when the table list failed', async () => {
    const seen = serve({ tablesStatus: 500 });
    renderEditor({ operation: 'list_rows', table_id: DUMMY.id });
    await settle();

    expect(lines()).toEqual([]);
    expect(seen.missing).toBe(0);
  });

  it('says nothing in SQL mode', async () => {
    const seen = serve();
    renderEditor({ operation: 'sql_execution', activeTab: 'SQL mode', table_id: DUMMY.id });
    await settle();

    expect(lines()).toEqual([]);
    expect(seen.missing).toBe(0);
  });

  const stored = {
    list_rows: { list_rows: { limit: '1', where_filters: {} } },
    create_row: { create_row: { a: { column: 'col-id', value: '1' } } },
    update_rows: { update_rows: { columns: {}, where_filters: {} } },
    delete_rows: { delete_rows: { limit: 1, order_column: 'id', order_column_id: 'col-id' } },
    bulk_update_with_primary_key: {
      bulk_update_with_primary_key: { primary_key: ['id'], primary_key_ids: ['col-id'], rows_update: '{{[]}}' },
    },
    bulk_upsert_with_primary_key: {
      bulk_upsert_with_primary_key: { primary_key: ['id'], primary_key_ids: ['col-id'], rows: '{{[]}}' },
    },
  };

  it.each(Object.entries(stored))('leaves a %s query on a missing table as stored', async (operation, options) => {
    serve();
    const spies = renderEditor({ operation, table_id: DUMMY.id, ...options });
    await firstLine();
    await settle();

    expect(spies.optionchanged.mock.calls).toEqual([]);
    expect(spies.optionsChanged.mock.calls).toEqual([]);
  });

  it.each([
    ['joined table', ORDERS.id, DUMMY.id],
    ['base table', DUMMY.id, ORDERS.id],
  ])('leaves a join with a missing %s as stored', async (_case, base, joined) => {
    const seen = serve();
    const spies = renderEditor(joinQuery(base, joined));
    await firstLine();
    await waitFor(() => expect(seen.metadata).toBe(1));
    await settle();

    expect(spies.optionchanged.mock.calls).toEqual([]);
    expect(spies.optionsChanged.mock.calls).toEqual([]);
  });

  it.each([
    [false, 'Table "payments" was deleted here'],
    [true, 'Table "payments" was deleted here, pull from git if git has it'],
  ])('says a table no branch has was deleted (git sync %s)', async (isGitSyncConfigured, text) => {
    act(() => useWorkspaceBranchesStore.setState({ isGitSyncConfigured }));
    serve();
    renderEditor({ operation: 'list_rows', table_id: DELETED.id });

    await firstLine();
    expect(lines()).toEqual([text]);
  });

  describe('outside an app version', () => {
    const onBranch = (isDefault: boolean) =>
      act(() =>
        useWorkspaceBranchesStore.setState({
          activeBranchId: 'branch-1',
          currentBranch: { id: 'branch-1', name: 'branch', is_default: isDefault },
        } as never)
      );
    const library = (isLibraryMode: boolean) =>
      act(() => useStore.setState({ queryLibrary: { ...useStore.getState().queryLibrary, isLibraryMode } }));
    const editors: Array<[string, Record<string, unknown>, boolean]> = [
      ['workflow', { queryName: 'workflowNode' }, false],
      ['Query Library', {}, true],
    ];

    afterEach(() => library(false));

    // The workflow editor renders the query forms, which decide what reaches this component.
    it('says nothing on a feature branch through the query form the workflow editor renders', async () => {
      onBranch(false);
      const seen = serve();
      const Form = (allSources as unknown as Record<string, React.ComponentType<Record<string, unknown>>>).Tooljetdb;
      render(
        <Form
          queryName="workflowNode"
          options={{ operation: 'list_rows', table_id: DUMMY.id }}
          optionchanged={() => {}}
          optionsChanged={() => {}}
          selectedDataSource={{ kind: 'tooljetdb' }}
          darkMode={false}
        />
      );
      await waitFor(() => expect(seen.tables).toBe(1));
      await settle();

      expect(lines()).toEqual([]);
      expect(seen.missing).toBe(0);
    });

    it.each(editors)('says nothing in the %s editor on a feature branch', async (_case, props, isLibrary) => {
      onBranch(false);
      library(isLibrary);
      const seen = serve();
      renderEditor({ operation: 'list_rows', table_id: DUMMY.id }, props);
      await settle();

      expect(lines()).toEqual([]);
      expect(seen.missing).toBe(0);
    });

    it.each(editors)('says it in the %s editor on the default branch', async (_case, props, isLibrary) => {
      onBranch(true);
      library(isLibrary);
      serve();
      renderEditor({ operation: 'list_rows', table_id: DUMMY.id }, props);

      await firstLine();
    });

    it('says it in an app on a feature branch', async () => {
      onBranch(false);
      serve();
      renderEditor({ operation: 'list_rows', table_id: DUMMY.id }, { queryName: 'getOrders' });

      await firstLine();
    });
  });

  // The App Builder hands each write back as the next options.
  function StatefulEditor({ initial }: { initial: Record<string, unknown> }) {
    const [options, setOptions] = React.useState(initial);
    return (
      <>
        <ToolJetDbOperations
          options={options}
          optionchanged={(key: string, value: unknown) => setOptions((prev) => ({ ...prev, [key]: value }))}
          optionsChanged={(changed: object) => setOptions((prev) => ({ ...prev, ...changed }))}
          darkMode={false}
          renderCopilot={() => null}
        />
        <output data-testid="stored">{JSON.stringify(options)}</output>
      </>
    );
  }
  const storedNow = () => JSON.parse(screen.getByTestId('stored').textContent ?? '{}');

  it('orders Delete rows by the primary key after a join that named a missing table', async () => {
    const seen = serve();
    render(<StatefulEditor initial={joinQuery(ORDERS.id, DUMMY.id)} />);
    await firstLine();
    await waitFor(() => expect(seen.metadata).toBe(1));
    await settle();
    expect(storedNow()).toEqual(joinQuery(ORDERS.id, DUMMY.id));

    await userEvent.click(screen.getByText('Join tables'));
    await userEvent.click(await screen.findByText('Delete rows'));

    await waitFor(() =>
      expect(storedNow().delete_rows).toEqual({ limit: 1, order_column: 'id', order_column_id: 'col-id' })
    );
  });
});
