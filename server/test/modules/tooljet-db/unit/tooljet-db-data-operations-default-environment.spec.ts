/** @group working */
import { TooljetDbDataOperationsService } from '@modules/tooljet-db/services/tooljet-db-data-operations.service';

jest.mock('express-http-proxy', () => () => jest.fn());

describe('TooljetDbDataOperationsService.run | TOOLJET_DB_DATA_QUERY_LEGACY_COMPAT environment override', () => {
  const organizationId = 'org-1';
  const appEnvironmentId = '44444444-4444-4444-8444-444444444444';
  const defaultEnvironmentId = '33333333-3333-4333-8333-333333333333';

  const operations: Array<[string, string]> = [
    ['list_rows', 'listRows'],
    ['create_row', 'createRow'],
    ['update_rows', 'updateRows'],
    ['delete_rows', 'deleteRows'],
    ['join_tables', 'joinTables'],
    ['sql_execution', 'sqlExecution'],
    ['bulk_update_with_primary_key', 'bulkUpdateWithPrimaryKey'],
    ['bulk_upsert_with_primary_key', 'bulkUpsertUsingPrimaryKey'],
  ];

  function buildService() {
    const relationResolverService = { defaultEnvironmentIdFor: jest.fn().mockResolvedValue(defaultEnvironmentId) };
    const service = new TooljetDbDataOperationsService(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      relationResolverService as any
    ) as any;
    for (const [, method] of operations) {
      jest.spyOn(service, method).mockResolvedValue({ status: 'ok', data: [] });
    }
    return { service, relationResolverService };
  }

  const buildContext = () => ({
    app: { id: 'app-1', organization_id: organizationId, environment_id: appEnvironmentId },
  });

  const runOperation = (service: any, operation: string, context: ReturnType<typeof buildContext>) =>
    service.run({}, { operation }, 'cache-id', new Date(), context);

  const flag = 'TOOLJET_DB_DATA_QUERY_LEGACY_COMPAT';
  let previousFlag: string | undefined;

  beforeEach(() => {
    previousFlag = process.env[flag];
    delete process.env[flag];
  });

  afterEach(() => {
    if (previousFlag === undefined) delete process.env[flag];
    else process.env[flag] = previousFlag;
  });

  it.each(operations)('should keep the app environment for %s when the flag is off', async (operation, method) => {
    const { service, relationResolverService } = buildService();
    const context = buildContext();

    await runOperation(service, operation, context);

    expect(relationResolverService.defaultEnvironmentIdFor).not.toHaveBeenCalled();
    expect(service[method]).toHaveBeenCalledWith(expect.anything(), context);
  });

  it.each(operations)(
    'should use the workspace default environment for %s when the flag is on',
    async (operation, method) => {
      process.env.TOOLJET_DB_DATA_QUERY_LEGACY_COMPAT = 'true';
      const { service, relationResolverService } = buildService();

      await runOperation(service, operation, buildContext());

      expect(relationResolverService.defaultEnvironmentIdFor).toHaveBeenCalledWith(organizationId);
      expect(service[method]).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          app: expect.objectContaining({
            id: 'app-1',
            organization_id: organizationId,
            environment_id: defaultEnvironmentId,
          }),
        })
      );
    }
  );

  it('should not mutate the context the caller passed in when the flag is on', async () => {
    process.env.TOOLJET_DB_DATA_QUERY_LEGACY_COMPAT = 'true';
    const { service } = buildService();
    const context = buildContext();

    await runOperation(service, 'list_rows', context);

    expect(context.app.environment_id).toBe(appEnvironmentId);
  });

  it('keeps workspace defaults independent across concurrent operations', async () => {
    process.env[flag] = 'true';
    const { service, relationResolverService } = buildService();
    const environments = new Map([
      [organizationId, defaultEnvironmentId],
      ['org-2', appEnvironmentId],
    ]);
    relationResolverService.defaultEnvironmentIdFor.mockImplementation(async (workspaceId) =>
      environments.get(workspaceId)
    );

    await Promise.all(
      Array.from({ length: 256 }, (_, index) => {
        const [operation] = operations[index % operations.length];
        const context = buildContext();
        // Alternate the workspace each time the full operation matrix repeats.
        context.app.organization_id = Math.floor(index / operations.length) % 2 === 0 ? organizationId : 'org-2';
        return runOperation(service, operation, context);
      })
    );

    expect(relationResolverService.defaultEnvironmentIdFor).toHaveBeenCalledTimes(256);
    for (const [, method] of operations) {
      const calls = service[method].mock.calls;
      expect(calls).toHaveLength(32);
      expect(calls.filter(([, context]) => context.app.organization_id === organizationId)).toHaveLength(16);
      for (const [, context] of calls) {
        expect(context.app.environment_id).toBe(environments.get(context.app.organization_id));
      }
    }
  });

  it('should treat any value other than "true" as off', async () => {
    process.env.TOOLJET_DB_DATA_QUERY_LEGACY_COMPAT = '1';
    const { service, relationResolverService } = buildService();

    await runOperation(service, 'list_rows', buildContext());

    expect(relationResolverService.defaultEnvironmentIdFor).not.toHaveBeenCalled();
  });
});
