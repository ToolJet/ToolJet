/**
 * Run and Preview right after typing in a query field.
 * The code editors commit a typed value on blur in a zero-delay timer, so clicking Run blurs the
 * field and fires the click before that commit lands. Real store; runQuery/previewQuery are swapped
 * for recorders so the test sees which options the run started with.
 */
import '@/test/setupMsw';
import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import config from 'config';
import { server } from '@/test/msw/server';
import useStore from '@/AppBuilder/_stores/store';
import { QueryManagerHeader } from '../../QueryManagerHeader';

jest.mock('lucide-react/dynamic.mjs', () => ({ DynamicIcon: () => null }));

global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const state = () => useStore.getState();
const OLD = { method: 'get', url: 'http://127.0.0.1:2/qa' };
const NEW = { method: 'get', url: 'http://127.0.0.1:3/qa' };

function seed(appType) {
  useStore.setState((s) => ({
    license: { featureAccess: { ...s.license.featureAccess, queryLibraryEnabled: true } },
  }));
  if (appType === 'query_library') state().queryLibrary.beginLibrarySession('workspace-a');
  else state().queryLibrary.endLibrarySession();
  state().setApp({ ...state().appStore.modules.canvas.app, appType }, 'canvas');
  state().dataQuery.setQueries([{ id: 'q1', name: 'getCustomer', kind: 'restapi', options: OLD }]);
  state().setQueryMapping('canvas');
  state().initialiseResolvedQuery(['q1'], 'canvas');
  useStore.setState((s) => ({
    currentVersionId: 'ver1',
    queryPanel: {
      ...s.queryPanel,
      selectedQuery: { id: 'q1', name: 'getCustomer', kind: 'restapi', options: OLD },
      selectedDataSource: { id: 'null', kind: 'restapi', name: 'restapi' },
    },
  }));
}

// What the editor's blur does: commit the typed value on the next tick.
const blurWithPendingCommit = () =>
  setTimeout(() => {
    useStore.setState((s) => ({
      queryPanel: { ...s.queryPanel, selectedQuery: { ...s.queryPanel.selectedQuery, options: NEW } },
    }));
  }, 0);

describe.each(['front-end', 'query_library'])('QueryManagerHeader (%s)', (appType) => {
  beforeEach(() => {
    server.use(
      http.get(`${config.apiUrl}/query-library/queries/q1/versions`, () =>
        HttpResponse.json({ drafts: [{ id: 'draft-a', name: 'v1', kind: 'restapi', options: OLD }], versions: [] })
      )
    );
    seed(appType);
  });

  it('runs with the value typed just before clicking Run', async () => {
    const seen = [];
    useStore.setState((s) => ({
      queryPanel: {
        ...s.queryPanel,
        runQuery: jest.fn(() => {
          seen.push(useStore.getState().queryPanel.selectedQuery.options.url);
          return Promise.resolve();
        }),
      },
    }));
    render(<QueryManagerHeader darkMode={false} activeTab={1} setActiveTab={jest.fn()} ref={React.createRef()} />);
    blurWithPendingCommit();
    // The library labels this button Preview (it has no separate Preview button).
    fireEvent.click(document.querySelector('[data-cy="query-run-button"]'));
    await waitFor(() => expect(seen).toEqual([NEW.url]));
  });
});

describe('QueryManagerHeader (front-end)', () => {
  beforeEach(() => seed('front-end'));

  it('previews with the value typed just before clicking Preview', async () => {
    const seen = [];
    useStore.setState((s) => ({
      queryPanel: {
        ...s.queryPanel,
        previewQuery: jest.fn((query) => {
          seen.push(query.options.url);
          return Promise.resolve();
        }),
      },
    }));
    render(<QueryManagerHeader darkMode={false} activeTab={1} setActiveTab={jest.fn()} ref={React.createRef()} />);
    blurWithPendingCommit();
    fireEvent.click(document.querySelector('[data-cy="query-preview-button"]'));
    await waitFor(() => expect(seen).toEqual([NEW.url]));
  });
});
