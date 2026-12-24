import * as Y from 'yjs';
import { observeSharedChanges, COMMENTS_KEY, UPDATES_KEY } from '../sharedChanges';

// Two real Yjs docs stand in for two editors: an update applied from the other doc is a remote change.
const twoEditors = () => {
  const mine = new Y.Doc();
  const theirs = new Y.Doc();
  const sync = () => Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs));
  return { mine: mine.getMap('updates'), theirs: theirs.getMap('updates'), sync };
};

describe('observeSharedChanges', () => {
  it('should hand a remote component update to onUpdates only', () => {
    const { mine, theirs, sync } = twoEditors();
    const onUpdates = jest.fn();
    const onComments = jest.fn();
    observeSharedChanges(mine, { onUpdates, onComments });

    theirs.set(UPDATES_KEY, { type: 'components', operation: 'parent' });
    sync();

    expect(onUpdates).toHaveBeenCalledTimes(1);
    expect(onUpdates).toHaveBeenCalledWith({ type: 'components', operation: 'parent' });
    expect(onComments).not.toHaveBeenCalled();
  });

  it('should hand a remote comments signal to onComments without replaying the last component update', () => {
    const { mine, theirs, sync } = twoEditors();
    theirs.set(UPDATES_KEY, { type: 'components', operation: 'parent' });
    sync();
    const onUpdates = jest.fn();
    const onComments = jest.fn();
    observeSharedChanges(mine, { onUpdates, onComments });

    theirs.set(COMMENTS_KEY, { appId: 'app-1', threadId: 'thread-1' });
    sync();

    expect(onComments).toHaveBeenCalledWith({ appId: 'app-1', threadId: 'thread-1' });
    expect(onUpdates).not.toHaveBeenCalled();
  });

  it('should ignore changes made by this editor', () => {
    const { mine } = twoEditors();
    const onUpdates = jest.fn();
    const onComments = jest.fn();
    observeSharedChanges(mine, { onUpdates, onComments });

    mine.set(COMMENTS_KEY, { appId: 'app-1', threadId: 'thread-1' });
    mine.set(UPDATES_KEY, { type: 'components' });

    expect(onUpdates).not.toHaveBeenCalled();
    expect(onComments).not.toHaveBeenCalled();
  });

  it('should stop handing changes over once unsubscribed', () => {
    const { mine, theirs, sync } = twoEditors();
    const onComments = jest.fn();
    const stop = observeSharedChanges(mine, { onUpdates: jest.fn(), onComments });

    stop();
    theirs.set(COMMENTS_KEY, { appId: 'app-1', threadId: 'thread-1' });
    sync();

    expect(onComments).not.toHaveBeenCalled();
  });
});
