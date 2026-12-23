import * as database from '@helpers/database.helper';
import { OrganizationConstantType } from '@modules/organization-constants/constants';
import { OrganizationConstantsService } from '@modules/organization-constants/service';
import { OrganizationConstantRepository } from '@modules/organization-constants/repository';
import { OrganizationConstantsUtilService } from '@modules/organization-constants/util.service';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';

/** @group platform */
describe('OrganizationConstantsService.update', () => {
  const constant = { id: 'constant', constantName: 'API', type: OrganizationConstantType.GLOBAL };
  const scope = { organizationId: 'workspace', allBranches: true };
  const environments = [{ id: 'development' }, { id: 'production' }];
  const repository = {
    findOne: jest.fn(),
    findUsageScope: jest.fn(),
    countDependents: jest.fn(),
    findDependents: jest.fn(),
  };
  const manager = { save: jest.fn(), findOne: repository.findOne };
  const constantsUtil = { encryptSecret: jest.fn(), updateOrgEnvironmentConstant: jest.fn() };
  const environmentUtil = { getAll: jest.fn(), get: jest.fn() };
  const service = new OrganizationConstantsService(
    repository as unknown as OrganizationConstantRepository,
    constantsUtil as unknown as OrganizationConstantsUtilService,
    environmentUtil as unknown as AppEnvironmentUtilService
  );

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(database, 'dbTransactionWrap').mockImplementation(async (operation) => operation(manager));
    repository.findOne.mockResolvedValue({ ...constant });
    repository.findUsageScope.mockResolvedValue(scope);
    repository.countDependents.mockResolvedValue(new Map([['constants:API', 7]]));
    repository.findDependents.mockResolvedValue({
      rows: Array.from({ length: 5 }, (_, index) => ({ name: `App ${index + 1}` })),
    });
    environmentUtil.getAll.mockResolvedValue(environments);
    environmentUtil.get.mockResolvedValue(environments[0]);
    constantsUtil.encryptSecret.mockResolvedValue('encrypted');
  });

  afterEach(() => jest.restoreAllMocks());

  it.each([false, true])(
    'should refuse a used rename before writing with multi-environment enabled = %s',
    async (multi) => {
      await expect(
        service.update(
          constant.id,
          scope.organizationId,
          { constant_name: 'NEW_API', value: 'new', environment_id: 'development' },
          'user',
          multi
        )
      ).rejects.toMatchObject({
        status: 400,
        message: 'Cannot rename this constant.\nUsed by:\nApp 1\nApp 2\nApp 3\nApp 4\nApp 5\nand 2 more',
      });

      expect(repository.findUsageScope).toHaveBeenCalledWith(scope.organizationId, { allBranches: true });
      expect(repository.findDependents).toHaveBeenCalledWith(scope, { prefix: 'constants', name: 'API' }, {}, 5, 0);
      expect(manager.save).not.toHaveBeenCalled();
      expect(constantsUtil.updateOrgEnvironmentConstant).not.toHaveBeenCalled();
    }
  );

  it('should rename an unused constant even when the new name is referenced', async () => {
    repository.countDependents.mockResolvedValue(new Map([['constants:NEW_API', 1]]));

    const updated = await service.update(constant.id, scope.organizationId, { constant_name: 'NEW_API' }, 'user');

    expect(updated.constantName).toBe('NEW_API');
    expect(manager.save).toHaveBeenCalledWith(expect.objectContaining({ constantName: 'NEW_API' }));
  });

  it.each([undefined, 'API'])('should allow a value update with name %s without scanning usage', async (name) => {
    const updated = await service.update(
      constant.id,
      scope.organizationId,
      { constant_name: name, value: 'new', environment_id: 'development' },
      'user'
    );

    expect(updated.constantName).toBe('API');
    expect(repository.findUsageScope).not.toHaveBeenCalled();
    expect(constantsUtil.updateOrgEnvironmentConstant).toHaveBeenCalledTimes(environments.length);
  });

  it('should not scan usage for a Server constant', async () => {
    repository.findOne.mockResolvedValue({ ...constant, type: OrganizationConstantType.SERVER });

    const updated = await service.update(constant.id, scope.organizationId, { constant_name: 'NEW_API' }, 'user');

    expect(updated.constantName).toBe('NEW_API');
    expect(repository.findUsageScope).not.toHaveBeenCalled();
  });
});
