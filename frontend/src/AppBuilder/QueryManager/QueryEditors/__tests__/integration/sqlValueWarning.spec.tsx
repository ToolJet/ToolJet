/** A SQL query with a {{ }} outside quotes shows a warning under its SQL box. */
import React from 'react';
import { act, within } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import DynamicForm from '@/_components/DynamicForm';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import { buildQuery } from '@/test/app-builder';
import { createAppBuilderControls } from '@/test/app-builder/controls';
import { render } from '@/test/test-utils';

// Icon adapter only (external package): the shared lucide mock crashes any ui/Button with an icon.
jest.mock('lucide-react/dynamic.mjs', () => ({ __esModule: true, DynamicIcon: () => null, iconNames: [] }));

const controls = createAppBuilderControls();
const Form = DynamicForm as any;
const Provider = ModuleProvider as any;

const codeBox = { query: { key: 'query', type: 'codehinter', editorType: 'multiline' } };
const params = { query_params: { key: 'query_params', type: 'react-component-headers', label: 'SQL Parameters' } };
const UNQUOTED = 'SELECT * FROM t WHERE id = {{components.a.value}}';
const QUOTED = "SELECT * FROM t WHERE id = '{{components.a.value}}'";

const form = (kind: string, query: string, { fields = {}, surface = 'right' as string | null } = {}) => (
  <Provider moduleId="canvas" isModuleMode={false}>
    <Form
      schema={{ properties: { ...codeBox, ...fields } }}
      layout="horizontal"
      selectedDataSource={{ id: `ds-${kind}`, kind, name: kind, options: {} }}
      options={{ mode: 'sql', query, query_params: [] }}
      optionsChanged={() => {}}
      optionchanged={() => {}}
      queryName="sqlQuery"
      surface={surface}
      isEditMode
    />
  </Provider>
);
const warning = () => document.querySelector('[data-cy="sql-value-warning"]');

beforeEach(() => {
  controls.observers.install();
  act(() => {
    useStore.setState((state: any) => {
      state.dataQuery.queries.modules.canvas = [buildQuery({ id: 'q-sql', name: 'sqlQuery', kind: 'postgresql' })];
    });
    (useStore.getState() as any).queryPanel.setSelectedQuery('q-sql');
  });
});
afterEach(() => controls.restore());

test('suggests SQL parameters where the query has them', () => {
  render(form('postgresql', UNQUOTED, { fields: params }));

  expect(warning()).toHaveTextContent('Security risk');
  expect(warning()).toHaveTextContent('read, change or delete your data');
  expect(warning()).toHaveTextContent('Use SQL parameters instead');
  expect(within(warning() as HTMLElement).getByRole('link', { name: /learn more/i })).toHaveAttribute(
    'href',
    'https://docs.tooljet.com/docs/data-sources/postgresql#parameterized-queries'
  );
});

test('suggests quotes or a null fallback where the query has no SQL parameters', () => {
  render(form('snowflake', UNQUOTED));

  expect(warning()).toHaveTextContent('{{value ?? null}}');
  expect(warning()).toHaveTextContent('Security risk');
  expect(warning()).not.toHaveTextContent('SQL parameters');
  expect(within(warning() as HTMLElement).queryByRole('link')).toBeNull();
});

test('goes away once the value is in quotes', () => {
  const { rerender } = render(form('postgresql', UNQUOTED));
  expect(warning()).toBeInTheDocument();

  rerender(form('postgresql', QUOTED));
  expect(warning()).toBeNull();
});

test('is not shown on data source forms', () => {
  render(form('postgresql', UNQUOTED, { surface: null }));

  expect(warning()).toBeNull();
});
