import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AppEnvironment } from '@entities/app_environments.entity';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import { RequestContext } from '@modules/request-context/service';

/** @group platform */
describe('AppEnvironmentUtilService effective environment setup', () => {
  const organizationId = 'org-1';

  const makeEnv = (overrides: Partial<AppEnvironment>): AppEnvironment =>
    ({
      organizationId,
      enabled: true,
      isDefault: false,
      ...overrides,
    }) as AppEnvironment;

  const devEnv = makeEnv({ id: 'dev', name: 'development', priority: 1 });
  const stagingEnv = makeEnv({ id: 'staging', name: 'staging', priority: 2 });
  const prodEnv = makeEnv({ id: 'prod', name: 'production', priority: 3, isDefault: true });

  const licenseTermsService = (multiEnvEnabled: boolean) =>
    ({ getLicenseTerms: jest.fn().mockResolvedValue(multiEnvEnabled) }) as unknown as LicenseTermsService;

  const managerWithRows = (rows: Partial<AppEnvironment>[]) => {
    const find = jest.fn().mockResolvedValue(rows);
    const findOne = jest.fn((_entity, options: { where: { id: string } }) =>
      Promise.resolve(rows.find((row) => row.id === options.where.id) ?? null)
    );
    const findOneOrFail = jest.fn(async (_entity, options: { where: Partial<AppEnvironment> }) => {
      const row = rows.find((candidate) =>
        Object.entries(options.where).every(([key, value]) => candidate[key] === value)
      );
      if (!row) throw new Error('EntityNotFound');
      return row;
    });
    return { find, findOne, findOneOrFail } as unknown as EntityManager;
  };

  // Mirrors the inRequest helper in app-validation/unit/service.spec.ts: runs `fn` inside a
  // fake request so the per-request memo (res.locals) is observable across calls.
  async function inRequest<T>(fn: (res: { locals: Record<string, unknown> }) => Promise<T>): Promise<T> {
    const res = { locals: {} };
    return RequestContext.cls.run(new RequestContext({} as any, res as any), () => fn(res));
  }

  describe('licensed workspace, all environments enabled', () => {
    const manager = managerWithRows([devEnv, stagingEnv, prodEnv]);
    const service = new AppEnvironmentUtilService(licenseTermsService(true));

    it('resolves the first enabled env as development', async () => {
      await expect(service.getFirstEnabledEnv(organizationId, manager)).resolves.toMatchObject({ id: 'dev' });
    });

    it('resolves the next enabled env after development as staging', async () => {
      await expect(service.getNextEnabledEnv(organizationId, 'dev', manager)).resolves.toMatchObject({
        id: 'staging',
      });
    });

    it('resolves the editable env as development', async () => {
      await expect(service.getEditableEnv(organizationId, manager)).resolves.toMatchObject({ id: 'dev' });
      await expect(service.canEdit(organizationId, 'dev', manager)).resolves.toBe(true);
      await expect(service.canEdit(organizationId, 'staging', manager)).resolves.toBe(false);
    });

    it('allows release since production is enabled', async () => {
      await expect(service.canRelease(organizationId, manager)).resolves.toBe(true);
    });
  });

  describe('licensed workspace, staging disabled', () => {
    const manager = managerWithRows([devEnv, { ...stagingEnv, enabled: false }, prodEnv]);
    const service = new AppEnvironmentUtilService(licenseTermsService(true));

    it('skips the disabled staging env and resolves next(dev) to production', async () => {
      await expect(service.getNextEnabledEnv(organizationId, 'dev', manager)).resolves.toMatchObject({
        id: 'prod',
      });
    });
  });

  describe('licensed workspace, production disabled', () => {
    const manager = managerWithRows([devEnv, stagingEnv, { ...prodEnv, enabled: false }]);
    const service = new AppEnvironmentUtilService(licenseTermsService(true));

    it('cannot release since production is disabled', async () => {
      await expect(service.canRelease(organizationId, manager)).resolves.toBe(false);
    });

    it('has no next enabled env after staging', async () => {
      await expect(service.getNextEnabledEnv(organizationId, 'staging', manager)).resolves.toBeNull();
    });
  });

  describe('unlicensed workspace', () => {
    const manager = managerWithRows([devEnv, stagingEnv, prodEnv]);
    const service = new AppEnvironmentUtilService(licenseTermsService(false));

    it('resolves exactly one enabled env (production), which is also editable', async () => {
      const { envs, editableEnvId } = await service.getEffectiveSetup(organizationId, manager);

      expect(envs.filter((env) => env.enabled)).toMatchObject([{ id: 'prod' }]);
      expect(editableEnvId).toBe('prod');
      await expect(service.canEdit(organizationId, 'prod', manager)).resolves.toBe(true);
      await expect(service.canEdit(organizationId, 'dev', manager)).resolves.toBe(false);
    });

    it('allows release', async () => {
      await expect(service.canRelease(organizationId, manager)).resolves.toBe(true);
    });

    it('resolves a missing environment to production, refuses development and passes an unknown id through', async () => {
      await expect(service.resolveEnvironmentId(organizationId, undefined, manager)).resolves.toBe('prod');
      await expect(service.resolveEnvironmentId(organizationId, 'prod', manager)).resolves.toBe('prod');
      await expect(service.resolveEnvironmentId(organizationId, 'dev', manager)).rejects.toThrow(ForbiddenException);
      await expect(service.resolveEnvironmentId(organizationId, 'foreign', manager)).resolves.toBe('foreign');
    });

    it('gets production when no environment id is given', async () => {
      await expect(service.get(organizationId, null, false, manager)).resolves.toMatchObject({ id: 'prod' });
      await expect(service.get(organizationId, null, true, manager)).resolves.toMatchObject({ id: 'prod' });
    });
  });

  describe('licensed workspace, every environment disabled', () => {
    const manager = managerWithRows([
      { ...devEnv, enabled: false },
      { ...stagingEnv, enabled: false },
      { ...prodEnv, enabled: false },
    ]);
    const service = new AppEnvironmentUtilService(licenseTermsService(true));

    it('refuses to pick an editable environment with 400', async () => {
      await expect(service.get(organizationId, null, true, manager)).rejects.toThrow(BadRequestException);
      await expect(service.resolveEnvironmentId(organizationId, undefined, manager)).rejects.toThrow(
        BadRequestException
      );
    });

    it('refuses a disabled environment with 403', async () => {
      await expect(service.resolveEnvironmentId(organizationId, 'staging', manager)).rejects.toThrow(
        ForbiddenException
      );
    });
  });

  describe('getAll', () => {
    it('returns all 3 rows with effective enabled and allowEdit, including disabled ones', async () => {
      const manager = managerWithRows([devEnv, { ...stagingEnv, enabled: false }, prodEnv]);
      const service = new AppEnvironmentUtilService(licenseTermsService(true));

      const result = await service.getAll(organizationId, undefined, manager);

      expect(result).toHaveLength(3);
      expect(result).toMatchObject([
        { id: 'dev', enabled: true, allowEdit: true },
        { id: 'staging', enabled: false, allowEdit: false },
        { id: 'prod', enabled: true, allowEdit: false },
      ]);
    });
  });

  describe('memoisation', () => {
    it('issues no query on a second resolver call within the same request', async () => {
      const findSpy = jest.fn().mockResolvedValue([devEnv, stagingEnv, prodEnv]);
      const manager = { find: findSpy, findOne: jest.fn().mockResolvedValue(null) } as unknown as EntityManager;
      const service = new AppEnvironmentUtilService(licenseTermsService(true));

      await inRequest(async () => {
        await service.getEffectiveSetup(organizationId, manager);
        await service.getEffectiveSetup(organizationId, manager);
      });

      expect(findSpy).toHaveBeenCalledTimes(1);
    });

    it('queries again outside of a request context, since there is nothing to memoise into', async () => {
      const findSpy = jest.fn().mockResolvedValue([devEnv, stagingEnv, prodEnv]);
      const manager = { find: findSpy, findOne: jest.fn().mockResolvedValue(null) } as unknown as EntityManager;
      const service = new AppEnvironmentUtilService(licenseTermsService(true));

      await service.getEffectiveSetup(organizationId, manager);
      await service.getEffectiveSetup(organizationId, manager);

      expect(findSpy).toHaveBeenCalledTimes(2);
    });
  });
});
