import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ListAppsV2QueryDto } from '@modules/apps/dashboard/dto/list.dto';
import { ListDataSourcesV2QueryDto } from '@modules/data-sources/dashboard/dto/list.dto';
import { assertSortAllowed, entryOrder, multiSelect, planPinInsert } from '@modules/apps/dashboard/sort';
import {
  DataSourceDashboardScope,
  rootCountsQuery,
  rootPageQuery,
  searchPageQuery,
  folderPageQuery,
} from '@modules/data-sources/dashboard/queries';

/** @group platform */
describe('Dashboard ordering', () => {
  it('should split mixed lists and retain invalid values for validation', () => {
    expect(multiSelect(['public, released', 'private', ''])).toEqual(['public', 'released', 'private']);
    expect(multiSelect([{}])).toEqual([{}]);
  });
  it('should default to caller activity and use deterministic name ties', () => {
    expect(entryOrder()).toBe('activity_at DESC NULLS LAST, LOWER(name), id');
    expect(entryOrder('name_desc')).toBe('LOWER(name) DESC, id');
  });
  it('should preserve manual order and reuse only visible slots when merging ranked pins', () => {
    expect(
      planPinInsert(
        [
          { id: 'a', position: null },
          { id: 'b', position: 7 },
          { id: 'c', position: null },
          { id: 'd', position: 2 },
          { id: 'e', position: null },
        ],
        10
      )
    ).toEqual({ ids: ['a', 'c', 'd', 'b', 'e'], positions: [2, 7, 11, 12, 13] });
  });
});

describe('Dashboard request validation', () => {
  it('should restrict last_modified to builders', () => {
    expect(() => assertSortAllowed('last_modified', true)).toThrow();
    expect(() => assertSortAllowed('last_modified', false)).not.toThrow();
    expect(() => assertSortAllowed('recent_activity', true)).not.toThrow();
    expect(entryOrder('last_modified')).toBe('last_modified_at DESC NULLS LAST, LOWER(name), id');
  });
  it('should accept comma lists and repeated parameters and reject invalid sorts and filters', () => {
    const query = plainToInstance(ListAppsV2QueryDto, {
      type: 'front-end',
      filter: ['public,released', 'private'],
      sort: 'name_asc',
    });
    expect(validateSync(query)).toEqual([]);
    expect(query.filter).toEqual(['public', 'released', 'private']);
    expect(
      validateSync(
        plainToInstance(ListAppsV2QueryDto, { type: 'workflow', sort: 'constructor', filter: 'public,unknown' })
      )
    ).toHaveLength(2);
    const sources = plainToInstance(ListDataSourcesV2QueryDto, { kind: ['mysql,postgresql', 'restapi'] });
    expect(validateSync(sources)).toEqual([]);
    expect(sources.kind).toEqual(['mysql', 'postgresql', 'restapi']);
  });
});

/** @group platform */
describe('Data source query parameters', () => {
  it('should bind connector kinds in every mode and keep the same filter for totals', () => {
    const scope: DataSourceDashboardScope = {
      userId: 'user',
      organizationId: 'workspace',
      branchId: 'branch',
      defaultBranchId: 'branch',
      visibleDataSourceIds: null,
      folderAccess: { kind: 'all' },
      git: { enabled: false, multiBranch: false },
      kind: ["custom'connector", 'mysql'],
      sort: 'name_desc',
    };
    const root = rootPageQuery(scope, 5, 0);
    const counts = rootCountsQuery(scope);
    expect(counts.params).toEqual(root.params.slice(0, -2));
    for (const query of [
      root,
      counts,
      folderPageQuery(scope, 'folder', 5, 0),
      searchPageQuery(scope, 'report', 5, 0),
    ]) {
      expect(query.params).toContainEqual(scope.kind);
      expect(query.sql).not.toContain("custom'connector");
      expect(query.sql).toContain('data_source_kind = ANY(');
      if (query !== counts) expect(query.sql).toContain(entryOrder('name_desc'));
    }
  });
});
