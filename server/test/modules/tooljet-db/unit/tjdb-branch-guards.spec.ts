/** @group database */
/**
 * The runtime refusal only covers paths a test runs. These read the code: a route or a name lookup added
 * without thinking about branches fails here. ee/test has the same checks for the private tree.
 */
import { tableNameLookups, unscopedTjdbControllers } from 'test-helper';

// Name lookups never reach the resolver's branch, so each one is accounted for here.
const ALLOWED_NAME_LOOKUPS: Record<string, { count: number; reason: string }> = {
  'src/modules/apps/util.service.ts': {
    count: 1,
    reason: 'names the tables an app queries; matches the development or registry name, not yet the branch one',
  },
  'src/modules/data-queries/library/library-export.util.ts': {
    count: 2,
    reason: 'SQL-mode library queries name tables; matched on the registry (default branch) name',
  },
  'src/modules/tooljet-db/guards/tjdb-schema-edit.guard.ts': {
    count: 1,
    reason: "checks sync state on the caller's branch; matched on the registry name",
  },
  'src/modules/tooljet-db/helpers/foreign-key-parent-lookup.ts': {
    count: 2,
    reason: 'error text for a foreign key parent; registry name fills in for a relation without its own',
  },
  'src/modules/tooljet-db/repository.ts': {
    count: 2,
    reason: 'names dependents for display; registry name fills in for a relation without its own',
  },
  'src/modules/tooljet-db/services/relation-resolver.service.ts': {
    count: 2,
    reason: 'the resolver: already filtered by the branch it resolved',
  },
  'src/modules/tooljet-db/services/tooljet-db-import-export.service.ts': {
    count: 1,
    reason: 'clash check on import, workspace-wide like create',
  },
  'src/modules/tooljet-db/services/tooljet-db-promote.service.ts': {
    count: 1,
    reason: 'promote is a default-branch operation: names its parents',
  },
  'src/modules/tooljet-db/services/tooljet-db-table-operations.service.ts': {
    count: 6,
    reason: 'duplicate checks and foreign key or placeholder names, workspace-wide while names are',
  },
};

describe('ToolJet Database branch guards', () => {
  it('should scope every controller that reaches ToolJet Database', () => {
    expect(
      unscopedTjdbControllers('src', {
        methodLevel: { 'src/modules/apps/controller.ts': ['tables'] },
        noTjdbRoutes: {},
      })
    ).toEqual([]);
  });

  it('should look a table up by name only where the allowlist says why', () => {
    const allowed = Object.fromEntries(Object.entries(ALLOWED_NAME_LOOKUPS).map(([file, { count }]) => [file, count]));

    expect(tableNameLookups('src')).toEqual(allowed);
  });
});
