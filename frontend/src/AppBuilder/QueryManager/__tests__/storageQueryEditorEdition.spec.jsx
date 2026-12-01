/**
 * The ToolJet Storage query editor is EE only. CE code cannot import it, so QueryEditors ships an inert
 * fallback and the edition registry swaps in the real editor from the EE submodule.
 */
import React from 'react';
import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { render, screen } from '@/test/test-utils';
import config from 'config';
import { allSources } from '../QueryEditors';

jest.mock('@/AppBuilder/CodeEditor', () => () => <input data-testid="code-field" />);

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const renderEditor = () => {
  const Editor = allSources.Tooljetstorage;
  return render(<Editor options={{ operation: 'upload', bucket: '' }} optionsChanged={jest.fn()} />);
};

describe('Storage query editor by edition', () => {
  const originalEdition = config.TOOLJET_EDITION;
  afterEach(() => {
    config.TOOLJET_EDITION = originalEdition;
  });

  beforeEach(() => {
    server.use(http.get('http://localhost:3000/api/storage/buckets', () => HttpResponse.json({ buckets: [] })));
  });

  it('renders the Storage editor on EE', async () => {
    config.TOOLJET_EDITION = 'ee';
    renderEditor();
    expect(await screen.findByRole('combobox', { name: 'Bucket' })).toBeInTheDocument();
  });

  it('renders the inert fallback on CE, with no storage request', () => {
    config.TOOLJET_EDITION = 'ce';
    renderEditor();
    expect(screen.getByText(/not available in this edition/i)).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Bucket' })).not.toBeInTheDocument();
  });
});
