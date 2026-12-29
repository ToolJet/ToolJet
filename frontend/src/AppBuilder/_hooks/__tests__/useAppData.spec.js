import { isEmbeddedModuleInstance, runPageSwitchLoad } from '../useAppData';

describe('isEmbeddedModuleInstance', () => {
  test('is true for a module embedded via ModuleViewer (mode=view, moduleMode=true)', () => {
    expect(isEmbeddedModuleInstance('view', true)).toBe(true);
  });

  test('is false for the top-level app/module viewer (mode=view, moduleMode=false)', () => {
    expect(isEmbeddedModuleInstance('view', false)).toBe(false);
  });

  test('is false for the module editor, which also sets moduleMode=true (mode=edit, moduleMode=true)', () => {
    expect(isEmbeddedModuleInstance('edit', true)).toBe(false);
  });

  test('is false for the app editor (mode=edit, moduleMode=false)', () => {
    expect(isEmbeddedModuleInstance('edit', false)).toBe(false);
  });
});

describe('runPageSwitchLoad', () => {
  const pageEvents = [{ event: { eventId: 'onPageLoad' } }];

  test('fires onPageLoad right away, without waiting for live queries to resume', () => {
    const handleEvent = jest.fn();
    const resumeLiveQueries = jest.fn(() => new Promise(() => {})); // never settles
    runPageSwitchLoad({ moduleId: 'canvas', pageEvents, resumeLiveQueries, handleEvent });
    expect(resumeLiveQueries).toHaveBeenCalledWith('canvas');
    expect(handleEvent).toHaveBeenCalledWith('onPageLoad', pageEvents, {}, 'canvas');
  });

  test('still fires onPageLoad, and logs, when resuming live queries fails', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const handleEvent = jest.fn();
    const failure = new Error('resume failed');
    runPageSwitchLoad({
      moduleId: 'canvas',
      pageEvents,
      resumeLiveQueries: jest.fn(() => Promise.reject(failure)),
      handleEvent,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(handleEvent).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(expect.any(String), failure);
    error.mockRestore();
  });

  test('still fires onPageLoad when resuming throws synchronously', () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const handleEvent = jest.fn();
    runPageSwitchLoad({
      moduleId: 'canvas',
      pageEvents,
      resumeLiveQueries: () => {
        throw new Error('boom');
      },
      handleEvent,
    });
    expect(handleEvent).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });
});
