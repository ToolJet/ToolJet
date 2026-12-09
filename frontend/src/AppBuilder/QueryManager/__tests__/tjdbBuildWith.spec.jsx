import '@/test/setupMsw';
import React, { useState } from 'react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { render, screen, waitFor, within } from '@/test/test-utils';
import userEvent from '@testing-library/user-event';
import { AppBuilderTestSession, defineAppBuilderScenario } from '@/test/app-builder';
import { authenticationService } from '@/_services';
import ToolJetDbOperations from '@/AppBuilder/QueryManager/QueryEditors/TooljetDatabase/ToolJetDbOperations';
import { QueryManagerHeader } from '@/AppBuilder/QueryManager/Components/QueryManagerHeader';
import { QueryCard } from '@/AppBuilder/QueryPanel/QueryCard';
import { BaseQueryManagerBody } from '@/AppBuilder/QueryManager/Components/QueryManagerBody';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';

describe('Table pickers', () => {
  const TABLES = [
    { id: 'students-id', table_name: 'students' },
    { id: 'courses-id', table_name: 'courses' },
    { id: 'teachers-id', table_name: 'teachers' },
  ];

  const builderSession = (usable) => ({
    current_organization_id: 'org-1',
    admin: false,
    tooljet_db_group_permissions: usable,
  });
  const PICKED = { is_all_usable: false, usable_tables_id: ['students-id', 'teachers-id'] };

  const joinOptions = {
    operation: 'join_tables',
    table_id: 'students-id',
    join_table: {
      from: { name: 'students-id', type: 'Table' },
      joins: [{ id: 1, joinType: 'INNER', conditions: { conditionsList: [{ leftField: { table: 'students-id' } }] } }],
      fields: [],
    },
  };

  const renderEditor = (options) =>
    render(
      <ToolJetDbOperations
        options={options}
        optionchanged={() => {}}
        optionsChanged={() => {}}
        darkMode={false}
        renderCopilot={() => null}
      />
    );

  const pickerOptions = async (picker) => {
    await userEvent.click(within(picker).getByRole('button'));
    const menu = await screen.findByRole('tooltip');
    return within(menu);
  };

  describe('TJDB table pickers and Build with', () => {
    beforeEach(() => {
      // jsdom has no IntersectionObserver; the code editors in the query form use it.
      window.IntersectionObserver = jest.fn(() => ({ observe: jest.fn(), disconnect: jest.fn() }));
      server.use(
        http.get('*/tooljet-db/organizations/:organizationId/tables', () => HttpResponse.json({ result: TABLES })),
        http.get('*/tooljet-db/organizations/:organizationId/table/:tableName', () =>
          HttpResponse.json({ result: { columns: [], foreign_keys: [] } })
        )
      );
    });

    afterEach(() => jest.restoreAllMocks());

    test('should list only usable tables in the Table name picker', async () => {
      jest.spyOn(authenticationService, 'currentSessionValue', 'get').mockReturnValue(builderSession(PICKED));
      const { container } = renderEditor({ operation: 'list_rows' });
      await waitFor(() => expect(container.querySelector('.tooljetdb-table-picker')).toBeInTheDocument());

      const menu = await pickerOptions(container.querySelector('.tooljetdb-table-picker'));

      expect(await menu.findByText('students')).toBeInTheDocument();
      expect(menu.getByText('teachers')).toBeInTheDocument();
      expect(menu.queryByText('courses')).not.toBeInTheDocument();
    });

    test('should still show the table name of a saved query on a table the builder cannot use', async () => {
      jest.spyOn(authenticationService, 'currentSessionValue', 'get').mockReturnValue(builderSession(PICKED));
      const { container } = renderEditor({ operation: 'list_rows', table_id: 'courses-id' });

      await waitFor(() =>
        expect(within(container.querySelector('.tooljetdb-table-picker')).getByText('courses')).toBeInTheDocument()
      );
    });

    test('should list only usable tables in the Joining Table picker', async () => {
      jest.spyOn(authenticationService, 'currentSessionValue', 'get').mockReturnValue(builderSession(PICKED));
      const { container } = renderEditor(joinOptions);
      await waitFor(() => expect(container.querySelector('[data-cy="tjdb-joining-table-picker"]')).toBeInTheDocument());

      const menu = await pickerOptions(container.querySelector('[data-cy="tjdb-joining-table-picker"]'));

      expect(await menu.findByText('teachers')).toBeInTheDocument();
      expect(menu.queryByText('courses')).not.toBeInTheDocument();
    });

    test('should list every table for a builder with Build with on all tables', async () => {
      jest
        .spyOn(authenticationService, 'currentSessionValue', 'get')
        .mockReturnValue(builderSession({ is_all_usable: true, usable_tables_id: [] }));
      const { container } = renderEditor({ operation: 'list_rows' });
      await waitFor(() => expect(container.querySelector('.tooljetdb-table-picker')).toBeInTheDocument());

      const menu = await pickerOptions(container.querySelector('.tooljetdb-table-picker'));

      expect(await menu.findByText('courses')).toBeInTheDocument();
    });
  });
});

describe('Locked query', () => {
  const scenario = defineAppBuilderScenario({
    id: 'tjdb-query-build-with-lock',
    name: 'ToolJet Database query locked without Build with',
    primarySeam: 'rtl',
    surface: 'app-editor',
    edition: 'ce',
    environment: 'development',
    layout: 'desktop',
    version: 'draft',
    transferPath: 'not-applicable',
    access: 'authenticated',
    capabilities: {
      observers: true,
      // The ToolJet Database query form reads the table list and the selected table's schema.
      network: [
        { url: '*/tooljet-db/organizations/:organizationId/tables', json: { result: [] } },
        { url: '*/tooljet-db/organizations/:organizationId/table/:tableName', json: { result: { columns: [] } } },
      ],
    },
  });

  const tjdbQuery = (tableId) => ({
    id: 'q1',
    name: 'tooljetdb1',
    kind: 'tooljetdb',
    data_source_id: 'tjdb-source',
    options: { operation: 'list_rows', table_id: tableId },
  });

  const Harness = ({ query }) => {
    const [activeTab, setActiveTab] = useState(1);
    return (
      <ModuleProvider moduleId="canvas" isModuleMode={false}>
        <QueryManagerHeader darkMode={false} activeTab={activeTab} setActiveTab={setActiveTab} />
        <BaseQueryManagerBody darkMode={false} activeTab={activeTab} />
        <div className="query-list">
          <QueryCard dataQuery={query} />
        </div>
      </ModuleProvider>
    );
  };

  let session;

  const renderQuery = async (query) => {
    jest.spyOn(authenticationService, 'currentSessionValue', 'get').mockReturnValue({
      admin: false,
      tooljet_db_group_permissions: { is_all_usable: false, usable_tables_id: ['students-id'] },
    });
    session = new AppBuilderTestSession({ scenario });
    await session.store.act((state) => {
      state.dataQuery.setQueries([query]);
      state.queryPanel.setSelectedQuery(query.id);
      state.queryPanel.setSelectedDataSource({ id: 'tjdb-source', kind: 'tooljetdb', name: 'tooljetdb' });
    });
    await session.store.act('setActiveRightSideBarTab', 'query');
    await session.store.act('setRightSidebarOpen', true);
    session.render(<Harness query={query} />);
  };

  afterEach(() => jest.restoreAllMocks());

  const previewButton = () =>
    within(document.querySelector('.query-manager-tabs-row')).getByRole('button', { name: /Preview/ });
  const queryDetails = () => document.querySelector('.tooljetdb-query-details');
  const cardMenu = () => document.querySelector('[data-cy="query-handler-menu-tooljetdb1"]');

  test('locks a saved query on a table the builder cannot use', async () => {
    await renderQuery(tjdbQuery('courses-id'));

    expect(screen.getByRole('button', { name: 'Rename query' })).toBeDisabled();
    expect(previewButton()).toBeDisabled();
    expect(cardMenu()).toBeNull();
    expect(queryDetails()).toHaveClass('disabled');
  });

  test('keeps a saved query on a usable table editable', async () => {
    await renderQuery(tjdbQuery('students-id'));

    expect(screen.getByRole('button', { name: 'Rename query' })).toBeEnabled();
    expect(previewButton()).toBeEnabled();
    expect(cardMenu()).not.toBeNull();
    expect(queryDetails()).not.toHaveClass('disabled');
  });
});
