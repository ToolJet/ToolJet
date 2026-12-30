describe('Exit after a crash', () => {
  let exitAfterCrash: typeof import('@otel/crash-exit').exitAfterCrash;
  let exit: jest.SpyInstance;

  beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers();
    exit = jest.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    ({ exitAfterCrash } = await import('@otel/crash-exit'));
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('logs the error and exits with 1 once telemetry is flushed', async () => {
    const error = new Error('boom');
    const flush = jest.fn().mockResolvedValue(undefined);
    exitAfterCrash(error, flush);
    await jest.advanceTimersByTimeAsync(0);
    expect(console.error).toHaveBeenCalledWith(expect.any(String), error);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('still exits when the flush fails', async () => {
    exitAfterCrash(new Error('boom'), () => {
      throw new Error('collector down');
    });
    await jest.advanceTimersByTimeAsync(0);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('gives a hanging flush 3 seconds', async () => {
    exitAfterCrash(new Error('boom'), () => new Promise(() => undefined));
    await jest.advanceTimersByTimeAsync(2999);
    expect(exit).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it('flushes once when errors keep coming', () => {
    const flush = jest.fn().mockReturnValue(new Promise(() => undefined));
    exitAfterCrash(new Error('one'), flush);
    exitAfterCrash(new Error('two'), flush);
    jest.advanceTimersByTime(0);
    return Promise.resolve().then(() => expect(flush).toHaveBeenCalledTimes(1));
  });
});
