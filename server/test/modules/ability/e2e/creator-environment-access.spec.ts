import { INestApplication } from '@nestjs/common';
import { initTestApp, closeTestApp, createUser, createApplication } from 'test-helper';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '@modules/apps/constants';

const ALL_ENVIRONMENTS = { development: true, staging: true, production: true, released: true };

/** @group platform */
describe('AbilityService | Creator environment access', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  it.each([
    ['app', APP_TYPES.FRONT_END, MODULES.APP],
    ['module', APP_TYPES.MODULE, MODULES.MODULES],
  ])('should give the creator of a %s all environments when no group gives access', async (_, type, resource) => {
    const admin = await createUser(nestApp, { email: `admin-${type}@tooljet.io` });
    const creator = await createUser(nestApp, {
      email: `creator-${type}@tooljet.io`,
      groups: ['end-user'],
      organization: admin.organization,
    });
    const created = await createApplication(nestApp, { name: `Owned ${type}`, user: creator.user, type });

    const permissions = await nestApp.get(AbilityService).resourceActionsPermission(creator.user, {
      resources: [{ resource }],
      organizationId: admin.organization.id,
    });

    expect(permissions[resource]?.appSpecificEnvironmentAccess?.[created.id]).toEqual(ALL_ENVIRONMENTS);
  });
});
