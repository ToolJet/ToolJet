import {
  getStreamState,
  registerQueryStream,
  unregisterQueryStream,
  closeQueryStream,
  closeModuleQueryStreams,
  closeAllQueryStreams,
  markQueryStreamsForResume,
  takeQueryStreamsToResume,
} from '@/AppBuilder/_utils/queryStreams';

const entry = () => ({ close: jest.fn(), onClosed: jest.fn() });

describe('query stream registry', () => {
  afterEach(() => closeAllQueryStreams({ forgetState: true }));

  it('closes one stream, calls onClosed, and keeps its state unless asked to forget', () => {
    const e = entry();
    getStreamState('canvas', 'q1').offsets[0] = 4;
    registerQueryStream('canvas', 'q1', e);
    expect(closeQueryStream('canvas', 'q1')).toBe(true);
    expect(e.close).toHaveBeenCalled();
    expect(e.onClosed).toHaveBeenCalled();
    expect(getStreamState('canvas', 'q1').offsets).toEqual({ 0: 4 });
    closeQueryStream('canvas', 'q1', { forgetState: true });
    expect(getStreamState('canvas', 'q1').offsets).toEqual({});
    expect(closeQueryStream('canvas', 'missing')).toBe(false);
  });

  it('closes per module or all, and unregister drops without closing', () => {
    const a = entry();
    const b = entry();
    const c = entry();
    registerQueryStream('canvas', 'q1', a);
    registerQueryStream('mod-1', 'q2', b);
    registerQueryStream('mod-1', 'q3', c);
    closeModuleQueryStreams('mod-1');
    expect(b.close).toHaveBeenCalled();
    expect(c.close).toHaveBeenCalled();
    expect(a.close).not.toHaveBeenCalled();
    unregisterQueryStream('canvas', 'q1');
    closeAllQueryStreams();
    expect(a.close).not.toHaveBeenCalled();
  });

  it('replaces an open stream for the same query, closing the old one', () => {
    const first = entry();
    const second = entry();
    registerQueryStream('canvas', 'q1', first);
    registerQueryStream('canvas', 'q1', second);
    expect(first.close).toHaveBeenCalledTimes(1);
    expect(first.onClosed).toHaveBeenCalledTimes(1);
    expect(second.close).not.toHaveBeenCalled();
    closeQueryStream('canvas', 'q1');
    expect(second.close).toHaveBeenCalledTimes(1);
  });

  // A page switch closes streams first; a later environment change must still forget what they saved.
  it('forgets saved state of already closed streams, per module or all', () => {
    const canvas = getStreamState('canvas', 'q1');
    const moduleState = getStreamState('mod-1', 'q2');
    const otherModule = getStreamState('mod-10', 'q3');

    closeModuleQueryStreams('mod-1');
    expect(getStreamState('mod-1', 'q2')).toBe(moduleState);

    closeModuleQueryStreams('mod-1', { forgetState: true });
    expect(getStreamState('mod-1', 'q2')).not.toBe(moduleState);
    expect(getStreamState('mod-10', 'q3')).toBe(otherModule);
    expect(getStreamState('canvas', 'q1')).toBe(canvas);

    closeAllQueryStreams();
    expect(getStreamState('canvas', 'q1')).toBe(canvas);

    closeAllQueryStreams({ forgetState: true });
    expect(getStreamState('canvas', 'q1')).not.toBe(canvas);
    expect(getStreamState('mod-10', 'q3')).not.toBe(otherModule);
  });

  it('forgets the state of open streams when closing all with forgetState', () => {
    const e = entry();
    getStreamState('canvas', 'q1').offsets[0] = 7;
    registerQueryStream('canvas', 'q1', e);
    closeAllQueryStreams({ forgetState: true });
    expect(e.close).toHaveBeenCalled();
    expect(getStreamState('canvas', 'q1')).toEqual({ offsets: {}, buffer: [], dropped: 0 });
  });

  // One throwing callback must not leave the other streams open.
  it('keeps closing the rest when a close or onClosed throws', () => {
    const throwsOnClose = {
      close: jest.fn(() => {
        throw new Error('close failed');
      }),
      onClosed: jest.fn(),
    };
    const throwsOnClosed = {
      close: jest.fn(),
      onClosed: jest.fn(() => {
        throw new Error('onClosed failed');
      }),
    };
    const healthy = entry();
    const moduleHealthy = entry();
    registerQueryStream('canvas', 'q1', throwsOnClose);
    registerQueryStream('canvas', 'q2', throwsOnClosed);
    registerQueryStream('canvas', 'q3', healthy);
    expect(() => closeAllQueryStreams()).not.toThrow();
    expect(throwsOnClose.onClosed).toHaveBeenCalled();
    expect(healthy.close).toHaveBeenCalled();
    expect(healthy.onClosed).toHaveBeenCalled();

    registerQueryStream('mod-1', 'q1', {
      close: jest.fn(() => {
        throw new Error('close failed');
      }),
    });
    registerQueryStream('mod-1', 'q2', moduleHealthy);
    expect(() => closeModuleQueryStreams('mod-1', { forgetState: true })).not.toThrow();
    expect(moduleHealthy.close).toHaveBeenCalled();
    expect(closeQueryStream('mod-1', 'q2')).toBe(false);
  });

  it('closeModuleQueryStreams returns the query ids of the streams it closed', () => {
    registerQueryStream('mod-1', 'q2', entry());
    registerQueryStream('mod-1', 'q3', entry());
    registerQueryStream('canvas', 'q1', entry());
    expect(closeModuleQueryStreams('mod-1').sort()).toEqual(['q2', 'q3']);
    expect(closeModuleQueryStreams('mod-1')).toEqual([]);
  });

  it('remembers streams to resume per module, merged until taken once', () => {
    markQueryStreamsForResume('canvas', ['q1']);
    markQueryStreamsForResume('canvas', ['q2']);
    markQueryStreamsForResume('mod-1', ['q3']);
    expect(takeQueryStreamsToResume('canvas').sort()).toEqual(['q1', 'q2']);
    expect(takeQueryStreamsToResume('canvas')).toEqual([]);
    expect(takeQueryStreamsToResume('mod-1')).toEqual(['q3']);
  });

  it('forgets streams to resume when the state is forgotten', () => {
    markQueryStreamsForResume('canvas', ['q1']);
    markQueryStreamsForResume('mod-1', ['q2']);
    closeModuleQueryStreams('mod-1', { forgetState: true });
    expect(takeQueryStreamsToResume('mod-1')).toEqual([]);
    closeAllQueryStreams({ forgetState: true });
    expect(takeQueryStreamsToResume('canvas')).toEqual([]);
  });
});
