/** @group unit */
import { BadRequestException } from '@nestjs/common';
import { TooljetDbEnvironmentAssignmentService } from '@modules/tooljet-db/services/tooljet-db-environment-assignment.service';
import { synthesizeBaseline } from '@modules/tooljet-db/helpers/baseline-synthesis';

jest.mock('@modules/tooljet-db/helpers/baseline-synthesis', () => ({
  ...jest.requireActual('@modules/tooljet-db/helpers/baseline-synthesis'),
  synthesizeBaseline: jest.fn(),
}));

describe('TooljetDbEnvironmentAssignmentService.repairBaseline', () => {
  it('should not record a baseline migration when no relation has a physical table', async () => {
    const relation = { id: 'rel-1', environmentId: 'env-1', branchId: 'branch-1', baselineError: 'broken' };
    const transaction = jest.fn();
    const manager: any = {
      findOne: jest.fn(async (entity: any) =>
        entity.name === 'WorkspaceBranch' ? { id: 'branch-1' } : { id: 'table-1' }
      ),
      find: jest.fn(async (entity: any) => (entity.name === 'InternalTableRelation' ? [relation] : [])),
      count: jest.fn(async () => 0),
      update: jest.fn(),
      transaction,
      connection: { createQueryRunner: () => ({ connect: jest.fn(), release: jest.fn(), query: jest.fn() }) },
    };
    const tjdbQueryRunner = {
      connect: jest.fn(),
      release: jest.fn(),
      query: jest.fn(async () => [{ exists: false }]),
    };
    const tooljetDbManager: any = { connection: { createQueryRunner: () => tjdbQueryRunner } };
    (synthesizeBaseline as jest.Mock).mockResolvedValue([{ sequence: 1, payload: {}, resultingSchema: {} }]);

    const service = new TooljetDbEnvironmentAssignmentService(
      manager,
      tooljetDbManager,
      {} as any,
      {} as any,
      {} as any,
      {} as any
    );

    await expect(service.repairBaseline('table-1', 'org-1')).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
    expect(manager.update).not.toHaveBeenCalled();
  });
});
