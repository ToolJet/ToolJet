import { ConstantListSort } from '../constants';
import { COMPARATORS, ConstantSortKey } from './constants-list';

/**
 * The new pin order after pinning `incoming`. The batch is sorted by `sort` first; each item then goes before
 * the first existing pin that `sort` ranks after it, or last. A dragged group is not sorted, so "first pin
 * ranked after it" is the rule that gives one answer for any order. Returns constant ids.
 */
export function planPinInsert(
  existing: ConstantSortKey[],
  incoming: ConstantSortKey[],
  sort: ConstantListSort
): string[] {
  const compare = COMPARATORS[sort];
  const pinned = new Set(existing.map((row) => row.id));
  const order = [...existing];
  for (const row of incoming.filter((r) => !pinned.has(r.id)).sort(compare)) {
    const at = order.findIndex((pin) => compare(row, pin) < 0);
    order.splice(at === -1 ? order.length : at, 0, row);
  }
  return order.map((row) => row.id);
}
