/** Keys of the shared Yjs map. Each holds the latest message of its kind; the last write wins. */
export const UPDATES_KEY = 'updates';
export const COMMENTS_KEY = 'comments';

/**
 * Hands each change another editor writes to the shared map to the handler of the key it wrote, so a comments signal
 * never replays the last component update. Returns the unsubscribe function.
 */
export function observeSharedChanges(ymap, { onUpdates, onComments }) {
  const observer = (events, transaction) => {
    if (transaction.local) return;
    const changed = new Set(events.flatMap((event) => [...(event.keysChanged ?? [])]));
    if (changed.has(UPDATES_KEY)) onUpdates(ymap.get(UPDATES_KEY));
    if (changed.has(COMMENTS_KEY)) onComments(ymap.get(COMMENTS_KEY));
  };
  ymap.observeDeep(observer);
  return () => ymap.unobserveDeep(observer);
}
