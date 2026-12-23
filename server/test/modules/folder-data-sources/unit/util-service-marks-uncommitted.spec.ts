/**
 * The folder is part of a data source's path in git, so changing it must flag the data source as
 * uncommitted: the dashboard tag and the pull guard both read that flag.
 *
 * @group platform
 */
import { In } from 'typeorm';
import { FolderDataSourcesUtilService } from '../../../../src/modules/folder-data-sources/util.service';
import { DataSourceVersion } from '../../../../src/entities/data_source_version.entity';

jest.mock('../../../../src/helpers/database.helper', () => ({
  dbTransactionWrap: jest.fn(),
  getConnectionInstance: jest.fn(),
}));
import { dbTransactionWrap } from '../../../../src/helpers/database.helper';

const BRANCH = 'branch-1';

describe('FolderDataSourcesUtilService | uncommitted flag', () => {
  let manager: Record<'find' | 'findOne' | 'delete' | 'create' | 'save' | 'update', jest.Mock>;
  const service = new FolderDataSourcesUtilService();

  const placed = (dataSourceId: string, folderId: string) => ({ id: `row-${dataSourceId}`, dataSourceId, folderId });

  const expectOnlyFlagged = (ids: string[]) => {
    expect(manager.update.mock.calls).toEqual([
      [
        DataSourceVersion,
        { dataSourceId: In(ids), branchId: BRANCH, isSynced: true, hasUncommittedChanges: false },
        { hasUncommittedChanges: true },
      ],
    ]);
  };

  beforeEach(() => {
    manager = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      create: jest.fn((_entity, data) => data),
      save: jest.fn(async (_entity, rows) => rows),
      update: jest.fn(),
    };
    (dbTransactionWrap as jest.Mock).mockImplementation((op) => op(manager));
  });

  it('should flag a data source added to a folder', async () => {
    await service.create('folder-1', 'ds-a', BRANCH);
    expectOnlyFlagged(['ds-a']);
  });

  it('should flag a data source moved between folders', async () => {
    manager.findOne.mockResolvedValue(placed('ds-a', 'folder-2'));
    await service.create('folder-1', 'ds-a', BRANCH);
    expectOnlyFlagged(['ds-a']);
  });

  it('should not flag a data source already in the folder', async () => {
    manager.findOne.mockResolvedValue(placed('ds-a', 'folder-1'));
    await service.create('folder-1', 'ds-a', BRANCH);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('should flag only the data sources a bulk add moves', async () => {
    manager.find.mockResolvedValue([placed('ds-a', 'folder-1'), placed('ds-b', 'folder-2')]);
    await service.bulkCreate('folder-1', ['ds-a', 'ds-b', 'ds-c'], BRANCH);
    expectOnlyFlagged(['ds-b', 'ds-c']);
  });

  it('should flag a data source removed from its folder', async () => {
    await service.remove('folder-1', 'ds-a', BRANCH);
    expectOnlyFlagged(['ds-a']);
  });

  it('should not flag when the removed data source was not in the folder', async () => {
    manager.delete.mockResolvedValue({ affected: 0 });
    await service.remove('folder-1', 'ds-a', BRANCH);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('should flag only the data sources a bulk remove takes out of a folder', async () => {
    manager.find.mockResolvedValue([placed('ds-a', 'folder-1')]);
    await service.bulkRemove(['ds-a', 'ds-root'], BRANCH);
    expectOnlyFlagged(['ds-a']);
  });

  it('should not flag when a bulk remove finds nothing in a folder', async () => {
    await service.bulkRemove(['ds-root'], BRANCH);
    expect(manager.update).not.toHaveBeenCalled();
  });

  it('should not flag a data source being deleted from the branch', async () => {
    await service.removeDataSourceFromFolders('ds-a', BRANCH, manager as never);
    expect(manager.update).not.toHaveBeenCalled();
  });
});
