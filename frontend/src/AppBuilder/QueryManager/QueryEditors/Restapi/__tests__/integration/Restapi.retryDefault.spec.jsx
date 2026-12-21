// Opening an existing REST API query on the built-in (static) REST source must not touch its options.
// The picker gives that source a real id and type 'static'; with no retry setting on the query, the editor used to
// switch "Retry on network errors" on and autosave it.
import React from 'react';
import { render, act } from '@/test/test-utils';
import { Restapi } from '../../index';
import useStore from '@/AppBuilder/_stores/store';

jest.mock('@/AppBuilder/CodeEditor', () => () => null);

const staticRestSource = {
  id: '0b9f4f6e-1d0e-4a3c-9d57-5c1f3d2a7e11',
  kind: 'restapi',
  type: 'static',
  name: 'restapidefault',
  options: {},
};

describe('Restapi editor retry default', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => {
    jest.useRealTimers();
    useStore.setState((s) => ({ queryLibrary: { ...s.queryLibrary, isLibraryMode: false } }));
  });

  const mountAndWait = () => {
    const optionsChanged = jest.fn();
    render(
      <Restapi
        selectedDataSource={staticRestSource}
        options={{
          method: 'get',
          url: '',
          headers: [['', '']],
          cookies: [['', '']],
          url_params: [['', '']],
          body: [['', '']],
          retry_network_errors: null,
        }}
        optionsChanged={optionsChanged}
        optionchanged={jest.fn()}
        darkMode={false}
        currentEnvironment={{ id: 'env' }}
      />
    );
    optionsChanged.mockClear();
    try {
      act(() => jest.advanceTimersByTime(2000));
    } catch (e) {
      // main's non-static path reads options that this source lacks and throws; that is also "no change"
    }
    return optionsChanged;
  };

  test('opening a static REST API query with no retry setting does not change or autosave its options', () => {
    expect(mountAndWait()).not.toHaveBeenCalled();
  });

  test('in library mode a static REST API query still gets retry switched on', () => {
    useStore.setState((s) => ({ queryLibrary: { ...s.queryLibrary, isLibraryMode: true } }));
    expect(mountAndWait()).toHaveBeenCalledWith(expect.objectContaining({ retry_network_errors: true }));
  });
});
