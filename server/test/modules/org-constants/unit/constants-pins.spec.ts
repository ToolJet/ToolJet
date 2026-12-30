/// <reference types="jest" />
import {
  buildConstantsPage,
  ConstantListRow,
  ConstantsPageQuery,
} from '@modules/organization-constants/helpers/constants-list';
import { planPinInsert } from '@modules/organization-constants/helpers/pin-order';
import { ConstantListSort, ConstantSource, OrganizationConstantType } from '@modules/organization-constants/constants';

const GLOBAL = OrganizationConstantType.GLOBAL;
const SECRET = OrganizationConstantType.SECRET;

const row = (overrides: Partial<ConstantListRow> & { name: string }): ConstantListRow => ({
  id: `id-${overrides.name}`,
  type: GLOBAL,
  source: ConstantSource.WORKSPACE,
  value: 'v',
  hasValue: true,
  environmentIdsWithValue: ['env-1'],
  lastModifiedAt: new Date('2026-01-01T00:00:00Z'),
  owner: null,
  modifiedBy: null,
  ...overrides,
});

const envRow = (name: string, type = GLOBAL): ConstantListRow =>
  row({ name, type, source: ConstantSource.ENV, id: `env:${type}:${name}`, lastModifiedAt: null });

const query = (overrides: Partial<ConstantsPageQuery> = {}): ConstantsPageQuery => ({
  type: GLOBAL,
  search: undefined,
  sources: [ConstantSource.WORKSPACE, ConstantSource.ENV],
  sort: ConstantListSort.NAME_ASC,
  page: 1,
  perPage: 50,
  ...overrides,
});

const names = (rows: { name: string }[]) => rows.map((r) => r.name);
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);

/** @group platform */
describe('constant pins calculation', () => {
  describe('planPinInsert', () => {
    const alpha = row({ name: 'alpha' });
    const beta = row({ name: 'beta' });
    const gamma = row({ name: 'gamma' });
    const delta = row({ name: 'delta' });

    it('should return the incoming batch in sort order when nothing is pinned', () => {
      const result = planPinInsert([], [gamma, alpha, beta], ConstantListSort.NAME_ASC);

      expect(result).toEqual(ids([alpha, beta, gamma]));
    });

    it('should slot a new pin between existing pins by the active sort', () => {
      const result = planPinInsert([alpha, gamma], [beta], ConstantListSort.NAME_ASC);

      expect(result).toEqual(ids([alpha, beta, gamma]));
    });

    it('should follow a descending sort', () => {
      const result = planPinInsert([gamma, alpha], [beta], ConstantListSort.NAME_DESC);

      expect(result).toEqual(ids([gamma, beta, alpha]));
    });

    it('should insert before the first pin the sort ranks after it when the group was dragged out of order', () => {
      // Dragged order: gamma, alpha. "beta" ranks before gamma, so it lands first.
      const result = planPinInsert([gamma, alpha], [beta], ConstantListSort.NAME_ASC);

      expect(result).toEqual(ids([beta, gamma, alpha]));
    });

    it('should append when the new pin ranks after every existing pin', () => {
      const result = planPinInsert([alpha, beta], [delta], ConstantListSort.NAME_ASC);

      expect(result).toEqual(ids([alpha, beta, delta]));
    });

    it('should order a bulk batch by the sort before inserting each item', () => {
      const result = planPinInsert([beta], [delta, alpha], ConstantListSort.NAME_ASC);

      expect(result).toEqual(ids([alpha, beta, delta]));
    });

    it('should place by last modified date for the modified sorts', () => {
      const old = row({ name: 'old', lastModifiedAt: new Date('2026-01-01T00:00:00Z') });
      const mid = row({ name: 'mid', lastModifiedAt: new Date('2026-02-01T00:00:00Z') });
      const recent = row({ name: 'recent', lastModifiedAt: new Date('2026-03-01T00:00:00Z') });

      const result = planPinInsert([recent, old], [mid], ConstantListSort.MODIFIED_DESC);

      expect(result).toEqual(ids([recent, mid, old]));
    });

    it('should not duplicate a constant that is already pinned', () => {
      const result = planPinInsert([alpha, beta], [beta], ConstantListSort.NAME_ASC);

      expect(result).toEqual(ids([alpha, beta]));
    });
  });

  describe('buildConstantsPage with pins', () => {
    const rows = [row({ name: 'a' }), row({ name: 'b' }), row({ name: 'c' }), row({ name: 'd' })];

    it('should put pinned rows first, in pin order, then the rest by sort', () => {
      const result = buildConstantsPage(rows, query({ pinnedIds: ['id-c', 'id-a'] }));

      expect(names(result.items)).toEqual(['c', 'a', 'b', 'd']);
      expect(result.items.map((r) => r.pinned)).toEqual([true, true, false, false]);
      expect(result.items.map((r) => r.pinPosition)).toEqual([0, 1, null, null]);
    });

    it('should count the pinned rows of the active type', () => {
      const result = buildConstantsPage(rows, query({ pinnedIds: ['id-c', 'id-a'] }));

      expect(result.counts.pinned).toBe(2);
      expect(result.total).toBe(4);
    });

    it('should keep pinned rows ahead of unpinned rows across pages', () => {
      const result = buildConstantsPage(rows, query({ pinnedIds: ['id-d'], perPage: 2, page: 2 }));

      expect(names(result.items)).toEqual(['b', 'c']);
    });

    it('should apply search to pinned rows', () => {
      const result = buildConstantsPage(rows, query({ pinnedIds: ['id-a', 'id-b'], search: 'b' }));

      expect(names(result.items)).toEqual(['b']);
      expect(result.counts.pinned).toBe(1);
    });

    it('should apply the source filter to pinned rows', () => {
      const mixed = [...rows, envRow('e')];

      const result = buildConstantsPage(
        mixed,
        query({ pinnedIds: ['id-a'], localPinIds: ['env:Global:e'], sources: [ConstantSource.ENV] })
      );

      expect(names(result.items)).toEqual(['e']);
      expect(result.counts.pinned).toBe(1);
    });

    it('should list database pins before local .env pins', () => {
      const mixed = [...rows, envRow('e1'), envRow('e2')];

      const result = buildConstantsPage(
        mixed,
        query({ pinnedIds: ['id-b'], localPinIds: ['env:Global:e2', 'env:Global:e1'] })
      );

      expect(names(result.items).slice(0, 3)).toEqual(['b', 'e2', 'e1']);
      expect(result.items.slice(0, 3).map((r) => r.pinPosition)).toEqual([0, 1, 2]);
    });

    it('should ignore local pin keys that match no row', () => {
      const result = buildConstantsPage(rows, query({ localPinIds: ['env:Global:removed'] }));

      expect(names(result.items)).toEqual(['a', 'b', 'c', 'd']);
      expect(result.counts.pinned).toBe(0);
    });

    it('should ignore pins of the other type', () => {
      const mixed = [...rows, row({ name: 's', type: SECRET })];

      const result = buildConstantsPage(mixed, query({ pinnedIds: ['id-s'] }));

      expect(names(result.items)).toEqual(['a', 'b', 'c', 'd']);
      expect(result.counts.pinned).toBe(0);
    });

    it('should not pin a workspace row that an .env constant of the same name replaced', () => {
      // mergeConstantRows already dropped the workspace row, so its pin id matches nothing.
      const result = buildConstantsPage([envRow('a')], query({ pinnedIds: ['id-a'] }));

      expect(result.items.map((r) => r.pinned)).toEqual([false]);
    });
  });
});
