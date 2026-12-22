/**
 * The query header shows the query's kind icon before its name, for every query; a library consumer shows the kind it
 * runs and its Query library badge. The name uses the header's free width instead of a fixed 25 character cap.
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import { QueryManagerHeader } from '../../QueryManagerHeader';

// External icon package adapter: the lucide dynamic icon loader needs a bundler.
jest.mock('lucide-react/dynamic.mjs', () => ({ DynamicIcon: () => null }));

// jsdom has no ResizeObserver (the header measures its width with one).
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const state = () => useStore.getState();

function seed(query, selectedDataSource) {
  state().queryLibrary.endLibrarySession();
  state().setApp({ ...state().appStore.modules.canvas.app, appType: 'front-end' }, 'canvas');
  state().dataQuery.setQueries([query]);
  state().setQueryMapping('canvas');
  state().initialiseResolvedQuery([query.id], 'canvas');
  useStore.setState((s) => ({
    currentVersionId: 'ver1',
    queryPanel: { ...s.queryPanel, selectedQuery: query, selectedDataSource },
  }));
}

const renderHeader = () =>
  render(<QueryManagerHeader darkMode={false} activeTab={1} setActiveTab={jest.fn()} ref={React.createRef()} />);

const headerIcon = () => document.querySelector('[data-cy="query-header-icon"]');

it('shows a plain query its kind icon before the name and no badge', () => {
  const query = { id: 'q1', name: 'getCustomer', kind: 'runjs', options: {} };
  seed(query, { id: 'null', kind: 'runjs', name: 'Run JavaScript code', type: 'static' });
  renderHeader();

  expect(headerIcon().querySelector('svg[data-file-name="runjs.svg"]')).toBeInTheDocument();
  expect(
    headerIcon().compareDocumentPosition(screen.getByText('getCustomer')) & Node.DOCUMENT_POSITION_FOLLOWING
  ).toBeTruthy();
  expect(document.querySelector('[data-cy="query-library-badge"]')).toBeNull();
});

it('shows a library consumer the kind it runs, not the Query library mark, with its badge', () => {
  const query = {
    id: 'q1',
    name: 'library1',
    kind: 'library',
    options: { libraryQueryId: 'lq1', libraryQueryVersionId: 'v1', libraryKind: 'runjs', inputs: {} },
  };
  seed(query, { id: 'null', kind: 'library', name: 'Query library' });
  renderHeader();

  expect(headerIcon().querySelector('svg[data-file-name="runjs.svg"]')).toBeInTheDocument();
  expect(headerIcon().querySelector('.lucide-library')).toBeNull();
  expect(document.querySelector('[data-cy="query-library-badge"]')).toHaveTextContent('Query library');
});

it('does not cap the name at a fixed width', () => {
  const query = { id: 'q1', name: 'SMPL_query_1hjkhgukghjkghjfdsfsdfsdfsdfsdf', kind: 'runjs', options: {} };
  seed(query, { id: 'null', kind: 'runjs', name: 'Run JavaScript code', type: 'static' });
  renderHeader();

  expect(document.querySelector('[data-cy="query-name-label"]').className).not.toMatch(/max-w-/);
});
