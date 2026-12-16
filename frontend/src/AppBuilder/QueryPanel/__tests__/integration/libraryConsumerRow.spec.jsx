/**
 * A query that runs a Query library query shows that query's own icon (RunJS, REST API, ...) and a "Query library"
 * badge after its name. The Query library source itself, in pickers and filters, keeps the Library mark.
 */
import React from 'react';
import { act, screen } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import { QueryCard } from '@/AppBuilder/QueryPanel/QueryCard';
import DataSourceIcon from '@/AppBuilder/QueryManager/Components/DataSourceIcon';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import { buildQuery } from '@/test/app-builder';
import { render } from '@/test/test-utils';

const consumer = buildQuery({
  id: 'q1',
  name: 'library1',
  kind: 'library',
  options: { libraryQueryId: 'lq1', libraryQueryVersionId: 'v1', libraryKind: 'runjs', inputs: {} },
});
const plain = buildQuery({ id: 'q2', name: 'plainQuery', kind: 'runjs' });

const rowOf = (name) => screen.getByText(name).closest('.query-row');

test('a library consumer row shows its query kind icon and a Query library badge after the name', () => {
  act(() => {
    useStore.setState((state) => {
      state.dataQuery.queries.modules.canvas = [consumer, plain];
    });
  });
  render(
    <ModuleProvider moduleId="canvas" isModuleMode={false}>
      <QueryCard dataQuery={consumer} />
      <QueryCard dataQuery={plain} />
    </ModuleProvider>
  );

  const row = rowOf('library1');
  expect(row.querySelector('.query-icon svg[data-file-name="runjs.svg"]')).toBeInTheDocument();
  expect(row.querySelector('.lucide-library')).toBeNull();
  const badge = row.querySelector('[data-cy="query-library-badge"]');
  expect(badge).toHaveTextContent('Query library');
  expect(screen.getByText('library1').compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  expect(rowOf('plainQuery').querySelector('[data-cy="query-library-badge"]')).toBeNull();
});

test('the Query library source keeps the Library mark', () => {
  const { container } = render(<DataSourceIcon source={{ kind: 'library', id: 'null', name: 'Query library' }} />);
  expect(container.querySelector('.lucide-library')).toBeInTheDocument();
});
