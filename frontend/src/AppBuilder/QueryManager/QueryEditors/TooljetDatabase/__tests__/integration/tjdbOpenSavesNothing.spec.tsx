// Opening a query saves nothing: a write marks the app as changed. Choosing an operation or a table still fills the key.
import '@/test/setupMsw';
import React from 'react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { render, screen, waitFor, act, userEvent } from '@/test/test-utils';
import useStore from '@/AppBuilder/_stores/store';
import { authenticationService } from '@/_services';
import ToolJetDbOperationsEditor from '../../ToolJetDbOperations';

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

const KEYS: Record<string, string> = { orders: 'id', items: 'sku' };
const ORDERS = { id: 'table-orders', table_name: 'orders' };
const ITEMS = { id: 'table-items', table_name: 'items' };

function serve() {
  const seen = { metadata: 0 };
  server.use(
    http.get('*/tooljet-db/organizations/:organizationId/tables', () => HttpResponse.json({ result: [ORDERS, ITEMS] })),
    http.get('*/tooljet-db/organizations/:organizationId/table/:tableName', ({ params }) => {
      seen.metadata += 1;
      const key = KEYS[params.tableName as string];
      return HttpResponse.json({
        result: {
          columns: [{ column_name: key, data_type: 'integer', keytype: 'PRIMARY KEY', column_id: `col-${key}` }],
          foreign_keys: [],
        },
      });
    })
  );
  return seen;
}

const writes = jest.fn();

// The App Builder hands each write back as the next options.
function StatefulEditor({ initial }: { initial: Record<string, unknown> }) {
  const [options, setOptions] = React.useState(initial);
  return (
    <>
      <ToolJetDbOperations
        options={options}
        optionchanged={(key: string, value: unknown) => {
          writes(key, value);
          setOptions((prev) => ({ ...prev, [key]: value }));
        }}
        optionsChanged={(changed: object) => setOptions((prev) => ({ ...prev, ...changed }))}
        darkMode={false}
        renderCopilot={() => null}
      />
      <output data-testid="stored">{JSON.stringify(options)}</output>
    </>
  );
}

// Lets every request and the effects it feeds finish.
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 100)));
const storedNow = () => JSON.parse(screen.getByTestId('stored').textContent ?? '{}');
const open = async (options: Record<string, unknown>) => {
  const seen = serve();
  render(<StatefulEditor initial={{ table_id: ORDERS.id, ...options }} />);
  await waitFor(() => expect(seen.metadata).toBeGreaterThan(0));
  await settle();
};
const choose = async (from: string, to: string) => {
  await userEvent.click(screen.getByText(from));
  await userEvent.click(await screen.findByText(to));
  await settle();
};

const bulkKey = (key: string) => ({ primary_key: [key], primary_key_ids: [`col-${key}`] });

describe('TJDB query editor | opening a query', () => {
  beforeEach(() => {
    writes.mockClear();
    jest
      .spyOn(authenticationService, 'currentSessionValue', 'get')
      .mockReturnValue({ current_organization_id: 'org-1' } as never);
    act(() => useStore.setState({ selectedEnvironment: { id: 'env-dev', name: 'development', priority: 1 } } as never));
  });

  afterEach(() => jest.restoreAllMocks());

  const stored: Array<[string, Record<string, unknown>]> = [
    ['list_rows', { list_rows: { limit: '1', where_filters: {} } }],
    ['create_row', { create_row: { a: { column: 'id', columnId: 'col-id', value: '1' } } }],
    ['update_rows', { update_rows: { columns: {}, where_filters: {} } }],
    ['delete_rows', { delete_rows: { limit: 1, order_column: 'id', order_column_id: 'col-id' } }],
    [
      'join_tables',
      {
        join_table: {
          from: { name: ORDERS.id, type: 'Table' },
          joins: [{ id: 1, joinType: 'INNER', conditions: { conditionsList: [{ operator: '=' }] } }],
          fields: [{ name: 'id', table: ORDERS.id }],
        },
      },
    ],
    ['bulk_update_with_primary_key', { bulk_update_with_primary_key: { ...bulkKey('id'), rows_update: '{{[]}}' } }],
    ['bulk_upsert_with_primary_key', { bulk_upsert_with_primary_key: { ...bulkKey('id'), rows: '{{[]}}' } }],
  ];

  it.each(stored)('saves nothing for a %s query', async (operation, options) => {
    await open({ operation, ...options });

    expect(writes.mock.calls).toEqual([]);
  });

  it.each([
    ['Delete rows', 'delete_rows', { order_column: 'id', order_column_id: 'col-id' }],
    ['Bulk update with primary key', 'bulk_update_with_primary_key', bulkKey('id')],
    ['Bulk upsert with primary key', 'bulk_upsert_with_primary_key', bulkKey('id')],
  ])('fills the key when %s is chosen', async (label, operation, key) => {
    await open({ operation: 'list_rows' });

    await choose('List rows', label);

    expect(storedNow()[operation]).toMatchObject(key);
  });

  it.each([
    ['delete_rows', { order_column: 'sku', order_column_id: 'col-sku' }],
    ['bulk_update_with_primary_key', bulkKey('sku')],
    ['bulk_upsert_with_primary_key', bulkKey('sku')],
  ])('fills the key of %s when another table is chosen', async (operation, key) => {
    const [, options] = stored.find(([name]) => name === operation)!;
    await open({ operation, ...options });

    await choose('orders', 'items');

    expect(storedNow()[operation]).toMatchObject(key);
  });

  describe('SQL mode disabled', () => {
    const host = window as unknown as { public_config?: Record<string, string> };
    let publicConfig: Record<string, string> | undefined;

    beforeEach(() => {
      publicConfig = host.public_config;
      host.public_config = { ...publicConfig, TJDB_SQL_MODE_DISABLE: 'true' };
    });
    afterEach(() => {
      host.public_config = publicConfig;
    });

    const modeDropdown = () => document.querySelector('[data-cy="tooljetdb-mode-dropdown"]');

    it('lets a saved SQL query switch back to GUI mode, and saves nothing until then', async () => {
      const options = {
        table_id: ORDERS.id,
        activeTab: 'SQL mode',
        operation: 'sql_execution',
        prev_operation_selected: 'list_rows',
        sql_execution: { sqlQuery: 'SELECT 1' },
      };
      await open(options);

      expect(writes.mock.calls).toEqual([]);
      expect(storedNow()).toEqual(options);
      expect(modeDropdown()).toBeInTheDocument();

      await choose('SQL mode', 'GUI mode');

      expect(storedNow()).toMatchObject({ activeTab: 'GUI mode', operation: 'list_rows' });
      expect(screen.getByText('List rows')).toBeInTheDocument();
      expect(modeDropdown()).not.toBeInTheDocument();
    });

    it('offers no mode choice on a GUI query', async () => {
      await open({ operation: 'list_rows' });

      expect(modeDropdown()).not.toBeInTheDocument();
    });
  });

  it.each([
    ['shows', 'on', undefined, 1],
    ['hides', 'off', 'true', 0],
  ])('%s the nested JSON hint with SQL mode %s', async (_, __, disabled, count) => {
    const host = window as unknown as { public_config?: Record<string, string> };
    const publicConfig = host.public_config;
    host.public_config = { ...publicConfig, ...(disabled && { TJDB_SQL_MODE_DISABLE: disabled }) };
    try {
      const seen = serve();
      server.use(
        http.get('*/tooljet-db/organizations/:organizationId/table/:tableName', () => {
          seen.metadata += 1;
          return HttpResponse.json({
            result: { columns: [{ column_name: 'meta', data_type: 'jsonb', column_id: 'col-meta' }], foreign_keys: [] },
          });
        })
      );
      render(
        <StatefulEditor
          initial={{
            table_id: ORDERS.id,
            operation: 'create_row',
            create_row: { a: { column: 'meta', columnId: 'col-meta', value: '1' } },
          }}
        />
      );
      await waitFor(() => expect(seen.metadata).toBeGreaterThan(0));
      await settle();

      expect(screen.queryAllByText(/Use SQL mode to update values/)).toHaveLength(count);
    } finally {
      host.public_config = publicConfig;
    }
  });
});
