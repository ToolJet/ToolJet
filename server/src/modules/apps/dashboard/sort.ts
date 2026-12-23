import { BadRequestException } from '@nestjs/common';

const orders = {
  recent_activity: 'activity_at DESC NULLS LAST, LOWER(name), id',
  last_modified: 'last_modified_at DESC NULLS LAST, LOWER(name), id',
  name_asc: 'LOWER(name), id',
  name_desc: 'LOWER(name) DESC, id',
  used_in_desc: 'used_in_count DESC NULLS LAST, LOWER(name), id',
  used_in_asc: 'used_in_count ASC NULLS LAST, LOWER(name), id',
};
export type DashboardSort = keyof typeof orders;
// Sorts by usage need a `used_in_count` column, so only lists that compute one accept them.
export const USED_IN_SORTS = ['used_in_desc', 'used_in_asc'];
export const DASHBOARD_SORTS = Object.keys(orders).filter((sort) => !USED_IN_SORTS.includes(sort));
export const USED_IN_FILTERS = ['used', 'unused'] as const;
export type UsedInFilter = (typeof USED_IN_FILTERS)[number];
export const APP_FILTERS = ['public', 'private', 'released'] as const;
export type AppFilter = (typeof APP_FILTERS)[number];

export function entryOrder(sort: DashboardSort = 'recent_activity'): string {
  return orders[sort];
}

// Search lists a folder's matching apps together; the folders themselves are ranked the way the dashboard sorts folders.
const groupOrders = {
  recent_activity: 'group_activity_at DESC NULLS LAST, group_name, folder_id',
  last_modified: 'group_modified_at DESC NULLS LAST, group_name, folder_id',
  name_asc: 'group_name, folder_id',
  name_desc: 'group_name DESC, folder_id',
  used_in_desc: 'group_name, folder_id',
  used_in_asc: 'group_name, folder_id',
};

export function groupOrder(sort: DashboardSort = 'recent_activity'): string {
  return groupOrders[sort];
}

export function assertSortAllowed(sort: string | undefined, isEndUser: boolean): void {
  if (isEndUser && sort === 'last_modified') throw new BadRequestException('Only builders can sort by last_modified');
}

export function multiSelect(value: unknown): unknown[] {
  const values: unknown[] = Array.isArray(value) ? value : [value];
  return values.flatMap((item) =>
    typeof item === 'string'
      ? item
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean)
      : [item]
  );
}

export interface RankedPin {
  id: string;
  position: number | null;
}

// Rows arrive in SQL sort order. Merge new rows into the manual order without moving
// existing pins relative to one another, even when that order differs from the sort.
export function planPinInsert(ranked: RankedPin[], maxPosition: number) {
  const current = ranked.filter((row) => row.position !== null).sort((a, b) => a.position - b.position);
  const positions = current.map((row) => row.position);
  const ids: string[] = [];
  const ranks = new Map(ranked.map((row, index) => [row.id, index]));
  let next = 0;
  for (const row of ranked) {
    if (row.position !== null) continue;
    while (next < current.length && ranks.get(current[next].id) < ranks.get(row.id)) ids.push(current[next++].id);
    ids.push(row.id);
    positions.push(++maxPosition);
  }
  return { ids: ids.concat(current.slice(next).map((row) => row.id)), positions };
}
