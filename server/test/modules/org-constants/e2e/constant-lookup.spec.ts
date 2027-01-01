import { INestApplication } from '@nestjs/common';
import {
  initTestApp,
  closeTestApp,
  createUser,
  ensureAppEnvironments,
  saveEntity,
  withRealTransactionsThenReset,
  getDefaultDataSource,
} from 'test-helper';
import { OrganizationConstantsUtilService } from '@modules/organization-constants/util.service';
import { OrganizationConstantType } from '@modules/organization-constants/constants';
import { OrganizationConstant } from '@entities/organization_constants.entity';
import { OrgEnvironmentConstantValue } from '@entities/org_environment_constant_values.entity';

/** @group platform */
describe('OrganizationConstantsUtilService.getOrgEnvironmentConstant', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  const service = () => app.get(OrganizationConstantsUtilService, { strict: false });

  const workspace = async (email: string) => {
    const { organization } = await createUser(app, { email, groups: ['admin', 'all_users'] });
    const environments = await ensureAppEnvironments(app, organization.id);
    const [development, staging] = [...environments].sort((a, b) => a.priority - b.priority);
    return { organizationId: organization.id, development: development.id, staging: staging.id };
  };

  const constant = async (
    organizationId: string,
    constantName: string,
    values: Record<string, string>,
    type = OrganizationConstantType.GLOBAL
  ) => {
    const saved = await saveEntity(OrganizationConstant, { organizationId, constantName, type });
    for (const [environmentId, value] of Object.entries(values)) {
      await saveEntity(OrgEnvironmentConstantValue, { organizationConstantId: saved.id, environmentId, value });
    }
  };

  const lookup = async (
    name: string,
    organizationId: string,
    environmentId: string,
    type = OrganizationConstantType.GLOBAL
  ) => (await service().getOrgEnvironmentConstant(name, organizationId, environmentId, type))?.value ?? null;

  it('returns the value of the asked environment', async () => {
    const { organizationId, development, staging } = await workspace('env@tooljet.io');
    await constant(organizationId, 'host', { [development]: 'dev-host', [staging]: 'staging-host' });

    expect(await lookup('host', organizationId, development)).toBe('dev-host');
    expect(await lookup('host', organizationId, staging)).toBe('staging-host');
  });

  it('returns null for a missing constant, or one without a value in that environment', async () => {
    const { organizationId, development, staging } = await workspace('missing@tooljet.io');
    await constant(organizationId, 'host', { [development]: 'dev-host' });

    expect(await lookup('nope', organizationId, development)).toBeNull();
    expect(await lookup('host', organizationId, staging)).toBeNull();
  });

  it("falls back to the workspace's default environment when none is given", async () => {
    const { organizationId } = await workspace('default-env@tooljet.io');
    const environments = await ensureAppEnvironments(app, organizationId);
    await constant(organizationId, 'host', Object.fromEntries(environments.map((env) => [env.id, `${env.name}-host`])));

    const defaultEnvironment = environments.find((env) => env.priority === 1);
    expect(await lookup('host', organizationId, undefined)).toBe(`${defaultEnvironment.name}-host`);
  });

  it('never returns the constant of another workspace', async () => {
    const owner = await workspace('owner@tooljet.io');
    const other = await workspace('other@tooljet.io');
    await constant(owner.organizationId, 'host', { [owner.development]: 'owner-host' });

    expect(await lookup('host', other.organizationId, owner.development)).toBeNull();
  });

  it('returns the constant of the asked type when both types share a name', async () => {
    const { organizationId, development, staging } = await workspace('types@tooljet.io');
    const { GLOBAL, SECRET } = OrganizationConstantType;
    await constant(organizationId, 'host', { [development]: 'secret-host', [staging]: 'secret-staging' }, SECRET);
    await constant(organizationId, 'host', { [development]: 'global-host' });

    expect(await lookup('host', organizationId, development, GLOBAL)).toBe('global-host');
    expect(await lookup('host', organizationId, development, SECRET)).toBe('secret-host');
    // Its missing value is not taken from the other constant.
    expect(await lookup('host', organizationId, staging, GLOBAL)).toBeNull();
  });

  it('needs only one pool connection', async () => {
    await withRealTransactionsThenReset(async () => {
      const { organizationId, development } = await workspace('pool@tooljet.io');
      await constant(organizationId, 'host', { [development]: 'dev-host' });

      const pool = (getDefaultDataSource().driver as any).master;
      let inUse = 0;
      let peak = 0;
      const acquired = () => (peak = Math.max(peak, ++inUse));
      const released = () => inUse--;
      pool.on('acquire', acquired);
      pool.on('release', released);
      try {
        expect(await lookup('host', organizationId, development)).toBe('dev-host');
      } finally {
        pool.off('acquire', acquired);
        pool.off('release', released);
      }

      expect(peak).toBe(1);
    });
  });
});
