/** @group database */
/**
 * The runtime refusal only covers paths a test runs. These read the code: a route or a name lookup added
 * without thinking about branches fails here. ee/test has the same checks for the private tree.
 */
import { relationReadsWithoutDroppedAt, tableNameLookups, unscopedTjdbControllers } from 'test-helper';

// Name lookups never reach the resolver's branch, so each one is accounted for here.
const ALLOWED_NAME_LOOKUPS: Record<string, { count: number; reason: string }> = {
  'src/modules/tooljet-db/guards/tjdb-schema-edit.guard.ts': {
    count: 1,
    reason: "matches the relation's own name on the caller's branch",
  },
  'src/modules/tooljet-db/helpers/branch-scope.ts': {
    count: 2,
    reason: 'the branch name lookup itself, and the name a dropped table had on the branch that dropped it',
  },
  'src/modules/tooljet-db/helpers/foreign-key-parent-lookup.ts': {
    count: 1,
    reason: 'names a parent by its relation on the branch',
  },
  'src/modules/tooljet-db/repository.ts': {
    count: 2,
    reason: 'names a table by its relation on the branch',
  },
  'src/modules/tooljet-db/services/relation-resolver.service.ts': {
    count: 3,
    reason: 'the resolver: already filtered by the branch it resolved, or names a table that is not on it',
  },
  'src/modules/tooljet-db/services/tooljet-db-environment-assignment.service.ts': {
    count: 1,
    reason: 'names a table by its relation on the branch',
  },
  'src/modules/tooljet-db/services/tooljet-db-import-export.service.ts': {
    count: 2,
    reason: 'the registry name may be held by a table the default branch does not have',
  },
  'src/modules/tooljet-db/services/tooljet-db-migration-sql-compiler.service.ts': {
    count: 1,
    reason: 'compares two names in a recorded request, looks nothing up',
  },
  'src/modules/tooljet-db/services/tooljet-db-table-operations.service.ts': {
    count: 5,
    reason:
      'a drop reads the registry name by id, to give it up; a refused drop names the tables by their relations; ' +
      "a table brought back looks for its name among the branch's live relations, and in the registry on default",
  },
  'src/modules/versions/util.service.ts': {
    count: 1,
    reason: 'display names in the promote-blocked response, a default-branch operation',
  },
};

// A read of relations that does not filter dropped_at says why it may see dropped ones.
const ALLOWED_UNTOMBSTONED_READS: Record<string, { count: number; reason: string }> = {
  'src/modules/tooljet-db/helpers/baseline-synthesis.ts': {
    count: 1,
    reason: 'maps a relation id to its table',
  },
  'src/modules/tooljet-db/services/relation-resolver.service.ts': {
    count: 3,
    reason: 'by relation id, or "has any relation at all", where a dropped one counts',
  },
  'src/modules/tooljet-db/services/tooljet-db-environment-assignment.service.ts': {
    count: 4,
    reason: 'rollout migrations: run before any table can be dropped on a branch',
  },
  'src/modules/tooljet-db/services/tooljet-db-migration-recorder.service.ts': {
    count: 1,
    reason: 'locks the relation the SQL ran on, by id',
  },
  'src/modules/tooljet-db/services/tooljet-db-table-operations.service.ts': {
    count: 5,
    reason: "by ids of relations already read live, a row lock by id, or a leftover table's dropped and live relations",
  },
  'src/modules/versions/util.service.ts': {
    count: 2,
    reason: 'by ids the resolver returned',
  },
};

const counts = (allowed: Record<string, { count: number }>) =>
  Object.fromEntries(Object.entries(allowed).map(([file, { count }]) => [file, count]));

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
    expect(tableNameLookups('src')).toEqual(counts(ALLOWED_NAME_LOOKUPS));
  });

  it('should filter dropped relations out of a read unless the allowlist says why not', () => {
    expect(relationReadsWithoutDroppedAt('src')).toEqual(counts(ALLOWED_UNTOMBSTONED_READS));
  });
});
