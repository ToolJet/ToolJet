/**
 * ToolJet-DB ability — proxy/view authorization
 *
 * Regression for the TJDB proxy authorization bypass:
 *  - A logged-in end-user with NO data query could reach PROXY_POSTGREST
 *    because the grant keyed on `!orgMismatch`, which is false when no data query is
 *    resolved (direct /proxy call with no `data-query-id` header). Any member of
 *    any role, including a foreign-workspace member switching via `tj-workspace-id`, was
 *    granted. Access now requires a resolved in-workspace data query (or builder/admin/tjdbCRUD).
 *  - VIEW_TABLE / VIEW_TABLES were granted unconditionally, letting end-users enumerate
 *    the workspace's internal tables. Now builder/admin/tjdbCRUD only.
 *
 * @group working
 */
import { FeatureAbilityFactory, needsTableEdit } from 'src/modules/tooljet-db/ability';
import { FEATURE_KEY } from 'src/modules/tooljet-db/constants';
import { InternalTable } from 'src/entities/internal_table.entity';
import { MODULES } from 'src/modules/app/constants/modules';

const ORG_A = 'org-a';
const ORG_B = 'org-b';
const TABLE_X = '11111111-1111-4111-8111-111111111111';
const TABLE_Y = '22222222-2222-4222-8222-222222222222';

type RoleFlags = {
  isSuperAdmin?: boolean;
  isAdmin?: boolean;
  isBuilder?: boolean;
  isEndUser?: boolean;
  tjdbCRUD?: boolean;
  tjdbCreate?: boolean;
  tjdbDelete?: boolean;
  tooljetDb?: { editableTablesId?: string[]; isAllEditable?: boolean };
};

/**
 * Drives the real FeatureAbilityFactory with a mocked data-query lookup and a role injected
 * via request.tj_user_permissions (so createAbility skips the live permission service).
 */
async function buildAbility(opts: {
  role: RoleFlags;
  organizationId?: string | null;
  dataQueryId?: string;
  /** The org the resolved data query's app belongs to (undefined => manager returns null). */
  dataQueryAppOrg?: string;
  dataQueryIsPublic?: boolean;
  tableId?: string;
  hasSession?: boolean;
  /** The data query's own operation and table; defaults to a read of TABLE_X. */
  dataQueryOptions?: Record<string, unknown>;
  /** The proxy request; defaults to a read of TABLE_X, matching the default data query. */
  method?: string;
  url?: string;
}) {
  const {
    role,
    organizationId = ORG_A,
    dataQueryId,
    dataQueryAppOrg,
    dataQueryIsPublic,
    tableId,
    hasSession = organizationId !== null,
    dataQueryOptions = { operation: 'list_rows', table_id: TABLE_X },
    method = 'GET',
    url = `/api/tooljet-db/proxy/${TABLE_X}`,
  } = opts;

  const dataQuery =
    dataQueryAppOrg === undefined
      ? null
      : {
          app: { organizationId: dataQueryAppOrg },
          appVersion: { isPublic: !!dataQueryIsPublic },
          options: dataQueryOptions,
        };

  const manager = { findOne: jest.fn().mockResolvedValue(dataQuery) };
  const abilityService = { resourceActionsPermission: jest.fn() };

  const factory = new FeatureAbilityFactory(manager as any, abilityService as any);

  const headers: Record<string, string> = {};
  if (organizationId !== null) headers['tj-workspace-id'] = organizationId;
  if (dataQueryId) headers['data-query-id'] = dataQueryId;

  const user = { id: 'user-1', organizationId: organizationId ?? undefined } as any;
  const request: any = {
    method,
    url,
    originalUrl: url,
    headers,
    tj_resource_id: tableId,
    user: hasSession ? user : undefined,
    tj_user_permissions: {
      isSuperAdmin: !!role.isSuperAdmin,
      isAdmin: !!role.isAdmin,
      isBuilder: !!role.isBuilder,
      isEndUser: !!role.isEndUser,
      tjdbCRUD: !!role.tjdbCRUD,
      tjdbCreate: !!role.tjdbCreate,
      tjdbDelete: !!role.tjdbDelete,
      [MODULES.TOOLJET_DATABASE]: {
        editableTablesId: role.tooljetDb?.editableTablesId ?? [],
        isAllEditable: !!role.tooljetDb?.isAllEditable,
        usableTablesId: [],
        isAllUsable: false,
      },
    },
  };

  return factory.createAbility(user, { moduleName: 'tooljet_database', features: [] }, [], request);
}

describe('ToolJet-DB FeatureAbilityFactory', () => {
  describe('PROXY_POSTGREST — data access', () => {
    const originalFlag = process.env.TOOLJET_DB_PROXY_LEGACY_COMPAT;

    beforeEach(() => {
      delete process.env.TOOLJET_DB_PROXY_LEGACY_COMPAT;
    });

    afterEach(() => {
      if (originalFlag === undefined) {
        delete process.env.TOOLJET_DB_PROXY_LEGACY_COMPAT;
      } else {
        process.env.TOOLJET_DB_PROXY_LEGACY_COMPAT = originalFlag;
      }
    });

    it.each([
      { flag: 'true', hasSession: true, allowed: true },
      { flag: 'true', hasSession: false, allowed: false },
      { flag: '1', hasSession: true, allowed: false },
      { flag: 'TRUE', hasSession: true, allowed: false },
      { flag: 'true ', hasSession: true, allowed: false },
    ])(
      'sets proxy access to $allowed with flag "$flag" and session $hasSession',
      async ({ flag, hasSession, allowed }) => {
        process.env.TOOLJET_DB_PROXY_LEGACY_COMPAT = flag;
        const ability = await buildAbility({ role: { isEndUser: true }, hasSession });

        expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(allowed);
      }
    );

    it('denies a builder without Edit a row change with the flag on', async () => {
      process.env.TOOLJET_DB_PROXY_LEGACY_COMPAT = 'true';
      const ability = await buildAbility({ role: { isBuilder: true }, tableId: TABLE_X, method: 'PATCH' });

      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(false);
    });

    it.each([
      { flag: 'true', hasSession: true, allowed: true },
      { flag: 'true', hasSession: false, allowed: false },
      { flag: undefined, hasSession: true, allowed: false },
    ])(
      'sets VIEW_TABLES and VIEW_TABLE to $allowed for an end-user with flag "$flag" and session $hasSession',
      async ({ flag, hasSession, allowed }) => {
        if (flag) process.env.TOOLJET_DB_PROXY_LEGACY_COMPAT = flag;
        const ability = await buildAbility({ role: { isEndUser: true }, hasSession });

        expect(ability.can(FEATURE_KEY.VIEW_TABLES, InternalTable)).toBe(allowed);
        expect(ability.can(FEATURE_KEY.VIEW_TABLE, InternalTable)).toBe(allowed);
        expect(ability.can(FEATURE_KEY.TABLE_MIGRATIONS, InternalTable)).toBe(false);
        expect(ability.can(FEATURE_KEY.TABLE_DEPENDENTS, InternalTable)).toBe(false);
      }
    );

    it('denies a logged-in end-user with NO data query (the bypass)', async () => {
      const ability = await buildAbility({ role: { isEndUser: true }, organizationId: ORG_A });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(false);
    });

    it('denies a foreign-workspace end-user switching workspace by header with no data query', async () => {
      // Session member operating with tj-workspace-id = ORG_A but no resolved data query.
      const ability = await buildAbility({ role: { isEndUser: true }, organizationId: ORG_A });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(false);
    });

    it('allows an end-user running a valid in-workspace data query (app runtime)', async () => {
      const ability = await buildAbility({
        role: { isEndUser: true },
        organizationId: ORG_A,
        dataQueryId: 'dq-1',
        dataQueryAppOrg: ORG_A,
      });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(true);
    });

    it('denies an end-user whose data query belongs to a different workspace (orgMismatch)', async () => {
      const ability = await buildAbility({
        role: { isEndUser: true },
        organizationId: ORG_A,
        dataQueryId: 'dq-1',
        dataQueryAppOrg: ORG_B,
      });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(false);
    });

    it('allows a builder without a data query', async () => {
      const ability = await buildAbility({ role: { isBuilder: true }, organizationId: ORG_A });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(true);
    });

    it('allows an admin without a data query', async () => {
      const ability = await buildAbility({ role: { isAdmin: true }, organizationId: ORG_A });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(true);
    });

    it('allows a tjdbCRUD custom-permission role (preserved) without a data query', async () => {
      const ability = await buildAbility({ role: { isEndUser: true, tjdbCRUD: true }, organizationId: ORG_A });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(true);
    });

    it('allows a public-app request (no org, public data query)', async () => {
      const ability = await buildAbility({
        role: { isEndUser: true },
        organizationId: null,
        dataQueryId: 'dq-1',
        dataQueryAppOrg: ORG_A,
        dataQueryIsPublic: true,
      });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(true);
    });
  });

  // A data query only opens the proxy for its own table and its own operation.
  describe('PROXY_POSTGREST — bound to the data query', () => {
    const endUserWith = (overrides: Parameters<typeof buildAbility>[0] extends infer O ? Partial<O> : never) =>
      buildAbility({
        role: { isEndUser: true },
        organizationId: ORG_A,
        dataQueryId: 'dq-1',
        dataQueryAppOrg: ORG_A,
        ...overrides,
      });
    const canProxy = async (overrides) =>
      (await endUserWith(overrides)).can(FEATURE_KEY.PROXY_POSTGREST, InternalTable);

    it("allows a HEAD on the read query's table", async () => {
      expect(await canProxy({ method: 'HEAD' })).toBe(true);
    });

    it('denies a read query used on another table', async () => {
      expect(await canProxy({ url: `/api/tooljet-db/proxy/${TABLE_Y}` })).toBe(false);
    });

    it.each([['POST'], ['PATCH'], ['PUT'], ['DELETE']])('denies a read query used for %s', async (method) => {
      expect(await canProxy({ method })).toBe(false);
    });

    it.each([
      ['create_row', 'POST'],
      ['update_rows', 'PATCH'],
      ['delete_rows', 'DELETE'],
    ])('allows a %s query its own method (%s) on its own table', async (operation, method) => {
      expect(await canProxy({ method, dataQueryOptions: { operation, table_id: TABLE_X } })).toBe(true);
    });

    it('denies a create_row query used to delete rows', async () => {
      expect(
        await canProxy({ method: 'DELETE', dataQueryOptions: { operation: 'create_row', table_id: TABLE_X } })
      ).toBe(false);
    });

    it.each([['join_tables'], ['sql_execution'], ['bulk_update_with_primary_key']])(
      'denies a %s query, which never runs through the proxy',
      async (operation) => {
        expect(await canProxy({ dataQueryOptions: { operation, table_id: TABLE_X } })).toBe(false);
      }
    );

    it('denies a read that embeds another table', async () => {
      expect(await canProxy({ url: `/api/tooljet-db/proxy/${TABLE_X}?select=*,${TABLE_Y}(*)` })).toBe(false);
    });

    it('denies a read that embeds another table behind URL encoding', async () => {
      expect(await canProxy({ url: `/api/tooljet-db/proxy/${TABLE_X}?select=*,${TABLE_Y}%28*%29` })).toBe(false);
    });

    it("denies a read that filters on another table's columns", async () => {
      expect(await canProxy({ url: `/api/tooljet-db/proxy/${TABLE_X}?${TABLE_Y}.id=eq.1` })).toBe(false);
    });

    it('denies a table addressed by a name placeholder', async () => {
      expect(await canProxy({ url: `/api/tooljet-db/proxy/\${other_table}` })).toBe(false);
    });

    it('allows a read of its own table with ordinary filters and environment', async () => {
      expect(
        await canProxy({ url: `/api/tooljet-db/proxy/${TABLE_X}?select=id,name&id=eq.1&environment_id=env-1` })
      ).toBe(true);
    });

    it("denies a public app's read query used on another table", async () => {
      const ability = await buildAbility({
        role: { isEndUser: true },
        organizationId: null,
        dataQueryId: 'dq-1',
        dataQueryAppOrg: ORG_A,
        dataQueryIsPublic: true,
        url: `/api/tooljet-db/proxy/${TABLE_Y}`,
      });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(false);
    });

    it('still allows a builder with Edit on all tables any table and method without a data query', async () => {
      const ability = await buildAbility({
        role: { isBuilder: true, tooljetDb: { isAllEditable: true } },
        organizationId: ORG_A,
        method: 'DELETE',
        url: `/api/tooljet-db/proxy/${TABLE_Y}`,
      });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(true);
    });
  });

  describe('VIEW_TABLE / VIEW_TABLES — table-metadata enumeration', () => {
    it('denies an end-user from listing/viewing tables (the enumeration leak)', async () => {
      const ability = await buildAbility({ role: { isEndUser: true }, organizationId: ORG_A });
      expect(ability.can(FEATURE_KEY.VIEW_TABLES, InternalTable)).toBe(false);
      expect(ability.can(FEATURE_KEY.VIEW_TABLE, InternalTable)).toBe(false);
    });

    it('allows builder / admin / tjdbCRUD to view tables', async () => {
      for (const role of [{ isBuilder: true }, { isAdmin: true }, { isEndUser: true, tjdbCRUD: true }]) {
        const ability = await buildAbility({ role, organizationId: ORG_A });
        expect(ability.can(FEATURE_KEY.VIEW_TABLES, InternalTable)).toBe(true);
      }
    });
  });

  describe('CREATE_TABLE / DROP_TABLE — the Create and Delete group permissions', () => {
    afterEach(() => {
      delete process.env.TOOLJET_DB_DISABLE_BUILDER_EDIT;
    });

    it('allows creating but not dropping a table with Create only', async () => {
      const ability = await buildAbility({ role: { isBuilder: true, tjdbCreate: true } });
      expect(ability.can(FEATURE_KEY.CREATE_TABLE, InternalTable)).toBe(true);
      expect(ability.can(FEATURE_KEY.DROP_TABLE, InternalTable)).toBe(false);
    });

    it('allows dropping but not creating a table with Delete only', async () => {
      const ability = await buildAbility({ role: { isBuilder: true, tjdbDelete: true } });
      expect(ability.can(FEATURE_KEY.DROP_TABLE, InternalTable)).toBe(true);
      expect(ability.can(FEATURE_KEY.CREATE_TABLE, InternalTable)).toBe(false);
    });

    it('denies creating and dropping a table with neither, even when table edits are allowed', async () => {
      const ability = await buildAbility({ role: { isBuilder: true, tooljetDb: { isAllEditable: true } } });
      expect(ability.can(FEATURE_KEY.CREATE_TABLE, InternalTable)).toBe(false);
      expect(ability.can(FEATURE_KEY.DROP_TABLE, InternalTable)).toBe(false);
      expect(ability.can(FEATURE_KEY.ADD_COLUMN, InternalTable)).toBe(true);
    });

    it('allows an admin to create and drop a table without either permission', async () => {
      const ability = await buildAbility({ role: { isAdmin: true } });
      expect(ability.can(FEATURE_KEY.CREATE_TABLE, InternalTable)).toBe(true);
      expect(ability.can(FEATURE_KEY.DROP_TABLE, InternalTable)).toBe(true);
    });

    it('denies a builder with Create and Delete when table changes are restricted to admins', async () => {
      process.env.TOOLJET_DB_DISABLE_BUILDER_EDIT = 'true';
      const ability = await buildAbility({ role: { isBuilder: true, tjdbCreate: true, tjdbDelete: true } });
      expect(ability.can(FEATURE_KEY.CREATE_TABLE, InternalTable)).toBe(false);
      expect(ability.can(FEATURE_KEY.DROP_TABLE, InternalTable)).toBe(false);
    });
  });

  describe('Edit on a table — schema and row changes on the Database page', () => {
    const TABLE_A = '11111111-1111-1111-1111-111111111111';
    const TABLE_B = '22222222-2222-2222-2222-222222222222';
    const EDIT_FEATURES = [
      FEATURE_KEY.ADD_COLUMN,
      FEATURE_KEY.DROP_COLUMN,
      FEATURE_KEY.EDIT_COLUMN,
      FEATURE_KEY.RENAME_TABLE,
      FEATURE_KEY.ADD_FOREIGN_KEY,
      FEATURE_KEY.UPDATE_FOREIGN_KEY,
      FEATURE_KEY.DELETE_FOREIGN_KEY,
      FEATURE_KEY.PROMOTE_TABLE,
      FEATURE_KEY.PROMOTE_TABLE_PREVIEW,
      FEATURE_KEY.REPAIR_BASELINE,
      FEATURE_KEY.ADD_RAW_SQL_MIGRATION,
      FEATURE_KEY.REVERT_MIGRATION,
      FEATURE_KEY.BULK_UPLOAD,
      FEATURE_KEY.SQL_EXECUTION,
    ];
    const builderWithEditOnA = { isBuilder: true, tooljetDb: { editableTablesId: [TABLE_A] } };

    afterEach(() => {
      delete process.env.TOOLJET_DB_DISABLE_BUILDER_EDIT;
    });

    it('allows every table change on a table the builder can edit', async () => {
      const ability = await buildAbility({ role: builderWithEditOnA, tableId: TABLE_A });
      for (const feature of EDIT_FEATURES)
        expect([feature, ability.can(feature, InternalTable)]).toEqual([feature, true]);
    });

    it('denies every table change on a table the builder cannot edit', async () => {
      const ability = await buildAbility({ role: builderWithEditOnA, tableId: TABLE_B });
      for (const feature of EDIT_FEATURES)
        expect([feature, ability.can(feature, InternalTable)]).toEqual([feature, false]);
    });

    it('allows table changes on any table with Edit on all tables', async () => {
      const ability = await buildAbility({
        role: { isBuilder: true, tooljetDb: { isAllEditable: true } },
        tableId: TABLE_B,
      });
      expect(ability.can(FEATURE_KEY.ADD_COLUMN, InternalTable)).toBe(true);
    });

    it('allows an admin to change any table without a grant', async () => {
      const ability = await buildAbility({ role: { isAdmin: true }, tableId: TABLE_B });
      expect(ability.can(FEATURE_KEY.ADD_COLUMN, InternalTable)).toBe(true);
    });

    it('denies table changes to a builder with Edit when table changes are restricted to admins', async () => {
      process.env.TOOLJET_DB_DISABLE_BUILDER_EDIT = 'true';
      const ability = await buildAbility({
        role: { isBuilder: true, tooljetDb: { isAllEditable: true } },
        tableId: TABLE_A,
      });
      expect(ability.can(FEATURE_KEY.ADD_COLUMN, InternalTable)).toBe(false);
    });

    it('still lets a builder without Edit view the table and its history', async () => {
      const ability = await buildAbility({ role: { isBuilder: true }, tableId: TABLE_B });
      for (const feature of [
        FEATURE_KEY.VIEW_TABLE,
        FEATURE_KEY.TABLE_MIGRATIONS,
        FEATURE_KEY.TABLE_DEPENDENTS,
        FEATURE_KEY.BASELINE_REPORT,
      ]) {
        expect(ability.can(feature, InternalTable)).toBe(true);
      }
    });

    it('lets a builder without Edit read rows through the proxy', async () => {
      const ability = await buildAbility({ role: builderWithEditOnA, tableId: TABLE_B, method: 'GET' });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(true);
    });

    it.each(['POST', 'PATCH', 'DELETE'])(
      'denies a builder without Edit a %s row change through the proxy',
      async (method) => {
        const ability = await buildAbility({ role: builderWithEditOnA, tableId: TABLE_B, method });
        expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(false);
      }
    );

    it('denies a builder without Edit a row change even with a data query header', async () => {
      const ability = await buildAbility({
        role: builderWithEditOnA,
        tableId: TABLE_B,
        method: 'PATCH',
        dataQueryId: 'dq-1',
        dataQueryAppOrg: ORG_A,
      });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(false);
    });

    it('allows a row change through the proxy on a table the builder can edit', async () => {
      const ability = await buildAbility({ role: builderWithEditOnA, tableId: TABLE_A, method: 'PATCH' });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(true);
    });

    it('keeps row changes through the proxy for a builder with Edit when table changes are restricted to admins', async () => {
      process.env.TOOLJET_DB_DISABLE_BUILDER_EDIT = 'true';
      const ability = await buildAbility({ role: builderWithEditOnA, tableId: TABLE_A, method: 'PATCH' });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(true);
    });

    it('allows an admin a row change through the proxy without a grant', async () => {
      const ability = await buildAbility({ role: { isAdmin: true }, tableId: TABLE_B, method: 'DELETE' });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(true);
    });

    it('keeps an end-user row change through an in-workspace data query', async () => {
      const ability = await buildAbility({
        role: { isEndUser: true },
        tableId: TABLE_X,
        method: 'POST',
        dataQueryId: 'dq-1',
        dataQueryAppOrg: ORG_A,
        dataQueryOptions: { operation: 'create_row', table_id: TABLE_X },
      });
      expect(ability.can(FEATURE_KEY.PROXY_POSTGREST, InternalTable)).toBe(true);
    });
  });
});

describe('needsTableEdit | requests that need Edit on one table, so only they load table permissions', () => {
  it.each([
    [[FEATURE_KEY.ADD_COLUMN], 'POST', true],
    [[FEATURE_KEY.PROXY_POSTGREST], 'PATCH', true],
    [[FEATURE_KEY.PROXY_POSTGREST], 'GET', false],
    [[FEATURE_KEY.VIEW_TABLE], 'GET', false],
    [[FEATURE_KEY.DROP_TABLE], 'DELETE', false],
  ])('should return %p %s -> %p', (features, method, expected) => {
    expect(needsTableEdit(features, method)).toBe(expected);
  });
});
