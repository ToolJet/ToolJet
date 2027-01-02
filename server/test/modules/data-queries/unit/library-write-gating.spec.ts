/**
 * Query writes that involve no library query run exactly as before the Query Library: no row lock, no wider read,
 * no added transaction. Only a write that touches a library consumer (stored kind `library`, or options that set a
 * `libraryQueryId`) takes the consumer row lock.
 */

import { ForbiddenException } from '@nestjs/common';
import { EntityNotFoundError } from 'typeorm';
import { DataQuery } from '@entities/data_query.entity';

const manager = { query: jest.fn(), findOne: jest.fn(), findOneOrFail: jest.fn() };

jest.mock('../../../../src/helpers/database.helper', () => ({
  dbTransactionWrap: jest.fn().mockImplementation(async (cb: (m: unknown) => Promise<unknown>) => cb(manager)),
}));

import { DataQueriesService } from '@modules/data-queries/service';

const LIBRARY_QUERY_ID = '11111111-1111-4111-8111-111111111111';
const LIBRARY_VERSION_ID = '22222222-2222-4222-8222-222222222222';

const rowLocks = () =>
  manager.query.mock.calls.filter(([sql]) => typeof sql === 'string' && /data_queries[\s\S]*FOR UPDATE/.test(sql));

describe('DataQueriesService library write gating', () => {
  const dataQueryRepository = {
    findOne: jest.fn(),
    getOneById: jest.fn(),
    updateOne: jest.fn(),
    getMany: jest.fn().mockResolvedValue([]),
  };
  const dataQueryUtilService = { validateQueryActionsAgainstEnvironment: jest.fn().mockResolvedValue(undefined) };
  const dataSourceRepository = { findOneOrFail: jest.fn() };
  const appValidationService = { check: jest.fn().mockResolvedValue({ errors: [], warnings: [] }) };
  const queryLibraryService = { assertEnabled: jest.fn(), authorizeDataSource: jest.fn() };
  const user = { id: 'u1', organizationId: 'org1' } as any;

  const service = new DataQueriesService(
    dataQueryRepository as any,
    dataQueryUtilService as any,
    dataSourceRepository as any,
    appValidationService as any,
    queryLibraryService as any,
    {} as any // gitSyncConfigsUtilService: no appVersion is loaded, so it is never read
  );

  beforeEach(() => {
    jest.clearAllMocks();
    manager.query.mockReset();
    manager.findOne.mockReset();
    manager.findOneOrFail.mockReset();
    dataQueryRepository.findOne.mockReset();
    dataQueryRepository.getOneById.mockReset();
  });

  it('update() takes no row lock for a non-library query', async () => {
    manager.findOne.mockResolvedValue({ id: 'q1', appVersionId: 'v1', name: 'getOrders', dataSourceId: 'ds1' });

    await service.update(user, 'v1', 'q1', { options: { code: '1' } } as any, 'restapi');

    expect(rowLocks()).toHaveLength(0);
    expect(manager.findOne).toHaveBeenCalledWith(DataQuery, {
      where: { id: 'q1', appVersionId: 'v1' },
      select: ['id', 'appVersionId', 'name', 'dataSourceId'],
    });
    expect(dataQueryRepository.updateOne).toHaveBeenCalledWith(
      'q1',
      { name: undefined, options: { code: '1' } },
      manager
    );
  });

  it('update() locks a library consumer row', async () => {
    const options = { libraryQueryId: LIBRARY_QUERY_ID, libraryQueryVersionId: LIBRARY_VERSION_ID, inputs: {} };
    // The stored consumer; any other lookup (the carried library parent) finds nothing.
    manager.findOne.mockImplementation(async (entity: unknown) =>
      entity === DataQuery
        ? { id: 'q1', appVersionId: 'v1', name: 'getOrders', options, dataSource: { kind: 'library' } }
        : null
    );

    await service.update(user, 'v1', 'q1', { options: { ...options, inputs: { a: '1' } } } as any, 'library');

    expect(rowLocks()).toHaveLength(1);
    expect(dataQueryRepository.updateOne).toHaveBeenCalled();
  });

  it('bulk update of non-library queries takes no row lock', async () => {
    dataQueryRepository.findOne.mockImplementation(async ({ where }) => ({
      id: where.id,
      appVersionId: 'v1',
      options: {},
      dataSource: { kind: 'restapi' },
    }));

    await service.bulkUpdateQueryOptions(user, 'v1', [
      { id: 'q1', options: { code: '1' } },
      { id: 'q2', options: { code: '2' } },
    ] as any);

    expect(rowLocks()).toHaveLength(0);
    expect(dataQueryRepository.updateOne).toHaveBeenCalledTimes(2);
  });

  it('bulk update locks library rows once, in sorted id order', async () => {
    const options = { libraryQueryId: LIBRARY_QUERY_ID, libraryQueryVersionId: LIBRARY_VERSION_ID, inputs: {} };
    const row = (id: string) => ({ id, appVersionId: 'v1', options, dataSource: { kind: 'library' } });
    dataQueryRepository.findOne.mockImplementation(async ({ where }) => row(where.id));
    // The re-read after the lock; the carried library parent finds nothing.
    manager.findOne.mockImplementation(async (entity: unknown, { where }) =>
      entity === DataQuery ? row(where.id) : null
    );

    await service.bulkUpdateQueryOptions(user, 'v1', [
      { id: 'q2', options },
      { id: 'q1', options },
    ] as any);

    const bulkLocks = manager.query.mock.calls.filter(([sql]) =>
      /ANY\(\$1::uuid\[\]\) ORDER BY id FOR UPDATE/.test(sql)
    );
    expect(bulkLocks).toEqual([[expect.any(String), [['q1', 'q2']]]]);
    expect(rowLocks()).toHaveLength(1);
    expect(dataQueryRepository.updateOne).toHaveBeenCalledTimes(2);
  });

  it('bulk update rejects a foreign query before locking', async () => {
    dataQueryRepository.findOne.mockImplementation(async ({ where }) =>
      where.id === 'q1' ? { id: 'q1', appVersionId: 'v1', options: {}, dataSource: { kind: 'restapi' } } : null
    );

    await expect(
      service.bulkUpdateQueryOptions(user, 'v1', [
        { id: 'q1', options: { code: '1' } },
        { id: 'foreign', options: { code: '2' } },
      ] as any)
    ).rejects.toBeInstanceOf(ForbiddenException);

    expect(rowLocks()).toHaveLength(0);
    expect(dataQueryRepository.updateOne).not.toHaveBeenCalled();
  });

  it('builder run write-back uses a plain update for a non-library query', async () => {
    const runAndGetResult = jest.spyOn(service as any, 'runAndGetResult').mockResolvedValue({ status: 'ok' });
    dataQueryRepository.getOneById.mockResolvedValue({
      id: 'q1',
      appVersionId: 'v1',
      options: {},
      dataSource: { id: 'ds1', kind: 'restapi' },
    });
    // The query is deleted mid-run: a re-read would fail, main's plain update just matches no row.
    manager.findOneOrFail.mockRejectedValue(new EntityNotFoundError(DataQuery, { id: 'q1' }));
    const options = { url: 'https://example.com' };

    await expect(
      service.runQueryOnBuilder(
        user,
        'q1',
        'env1',
        { options, resolvedOptions: {} } as any,
        { can: () => true } as any,
        { id: 'ds1' } as any,
        {} as any,
        'edit',
        undefined,
        { can: () => true } as any
      )
    ).resolves.toEqual({ status: 'ok' });

    expect(dataQueryRepository.updateOne).toHaveBeenCalledWith('q1', { options });
    expect(rowLocks()).toHaveLength(0);
    expect(runAndGetResult).toHaveBeenCalledTimes(1);
    runAndGetResult.mockRestore();
  });

  it('changeQueryDataSource does not lock when neither source is library', async () => {
    dataSourceRepository.findOneOrFail.mockResolvedValue({ id: 'ds2', kind: 'postgresql' });
    manager.findOne.mockResolvedValue({ id: 'q1', name: 'getOrders', appVersionId: 'v1' });

    await service.changeQueryDataSource(user, 'q1', { id: 'ds1', kind: 'restapi' } as any, 'ds2');

    expect(rowLocks()).toHaveLength(0);
    expect(manager.findOne).toHaveBeenCalledWith(DataQuery, {
      where: { id: 'q1' },
      select: ['id', 'name', 'appVersionId'],
    });
    expect(dataQueryRepository.updateOne).toHaveBeenCalledWith('q1', { dataSourceId: 'ds2' }, manager);
  });
});
