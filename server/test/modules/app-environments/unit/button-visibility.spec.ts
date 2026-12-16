import { EntityManager } from 'typeorm';
import { App } from '@entities/app.entity';
import { AppEnvironment } from '@entities/app_environments.entity';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';

/** @group platform */
describe('AppEnvironmentUtilService.calculateButtonVisibility', () => {
  const environment = (name: string, priority: number, enabled = true) =>
    ({ id: name, name, priority, enabled, isDefault: name === 'production' }) as AppEnvironment;

  function setup(enabled: { staging?: boolean; production?: boolean } = {}) {
    const environments = [
      environment('development', 1),
      environment('staging', 2, enabled.staging ?? true),
      environment('production', 3, enabled.production ?? true),
    ];
    const findOneOrFail = jest.fn().mockResolvedValue({
      id: 'planner-app',
      organizationId: 'planner-workspace',
      currentVersionId: 'released-version',
    });
    const manager = {
      findOneOrFail,
      find: jest.fn().mockResolvedValue(environments),
      findOne: jest.fn(async (entity, { where }) =>
        entity === AppEnvironment ? environments.find((env) => env.id === where.id) : null
      ),
    } as unknown as EntityManager;
    const utilService = new AppEnvironmentUtilService({
      getLicenseTerms: async () => true,
    } as unknown as LicenseTermsService);
    const visibility = (env: AppEnvironment) =>
      utilService.calculateButtonVisibility(true, env, 'planner-app', 'draft-version', manager);
    return { environments, findOneOrFail, visibility };
  }

  it('should retain workspace context for the app load subscriber while calculating promotion controls', async () => {
    const { environments, findOneOrFail, visibility } = setup();

    await expect(visibility(environments[0])).resolves.toEqual({
      shouldRenderPromoteButton: true,
      shouldRenderReleaseButton: false,
    });

    // App loads invoke AppsSubscriber, whose git configuration lookup requires organizationId.
    expect(findOneOrFail).toHaveBeenCalledWith(
      App,
      expect.objectContaining({
        select: expect.arrayContaining(['organizationId']),
        where: { id: 'planner-app' },
      })
    );
  });

  it('should hide promote when no enabled environment follows', async () => {
    const { environments, visibility } = setup({ production: false });

    await expect(visibility(environments[1])).resolves.toEqual({
      shouldRenderPromoteButton: false,
      shouldRenderReleaseButton: false,
    });
  });

  it('should hide release in production while production is disabled', async () => {
    const { environments, visibility } = setup({ production: false });

    await expect(visibility(environments[2])).resolves.toEqual({
      shouldRenderPromoteButton: false,
      shouldRenderReleaseButton: false,
    });
  });
});
