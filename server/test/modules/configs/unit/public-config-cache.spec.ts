import { ConfigService } from '@modules/configs/service';
import { InMemoryCacheService } from '@modules/inMemoryCache/in-memory-cache.service';
import { InstanceSettingsUtilService } from '@modules/instance-settings/util.service';

const makeService = (getSettings: jest.Mock) =>
  new ConfigService({ getSettings } as unknown as InstanceSettingsUtilService, new InMemoryCacheService());

/** @group platform */
describe('ConfigService.public_config cache', () => {
  // Concurrent /api/config calls on page load share one lookup, but nothing is kept once it settles, so
  // a setting changed through the API, directly in the database or on another server applies at once.

  beforeEach(() => new InMemoryCacheService().clear());

  it('shares one lookup between concurrent calls', async () => {
    const getSettings = jest.fn().mockResolvedValue({ ENABLE_COMMENTS: 'true' });
    const service = makeService(getSettings);

    await Promise.all([service.public_config(), service.public_config(), service.public_config()]);

    expect(getSettings).toHaveBeenCalledTimes(1);
  });

  it('reads the current settings on the next call after a lookup settles', async () => {
    const getSettings = jest
      .fn()
      .mockResolvedValueOnce({ ENABLE_COMMENTS: 'true' })
      .mockResolvedValueOnce({ ENABLE_COMMENTS: 'false' });
    const service = makeService(getSettings);
    await service.public_config();

    await expect(service.public_config()).resolves.toMatchObject({ ENABLE_COMMENTS: 'false' });
  });

  it("doesn't keep a failed lookup", async () => {
    const getSettings = jest
      .fn()
      .mockRejectedValueOnce(new Error('db down'))
      .mockResolvedValueOnce({ ENABLE_COMMENTS: 'true' });
    const service = makeService(getSettings);

    await expect(service.public_config()).rejects.toThrow('db down');

    await expect(service.public_config()).resolves.toMatchObject({ ENABLE_COMMENTS: 'true' });
  });
});

/** @group platform */
describe('ConfigService.public_config | ALLOWED_CLIENT_CONFIG_VARS', () => {
  const originalAllowList = process.env.ALLOWED_CLIENT_CONFIG_VARS;
  const addedVars: string[] = [];

  const configWith = (...names: string[]) => {
    process.env.ALLOWED_CLIENT_CONFIG_VARS = names.join(',');
    names.forEach((name) => {
      process.env[name] = `value-of-${name}`;
      addedVars.push(name);
    });
    return makeService(jest.fn().mockResolvedValue({})).public_config();
  };

  beforeEach(() => new InMemoryCacheService().clear());

  afterEach(() => {
    addedVars.splice(0).forEach((name) => delete process.env[name]);
    if (originalAllowList === undefined) delete process.env.ALLOWED_CLIENT_CONFIG_VARS;
    else process.env.ALLOWED_CLIENT_CONFIG_VARS = originalAllowList;
  });

  it.each([
    'MCP_OAUTH_EXCHANGE_SECRET',
    'SSO_GIT_OAUTH2_CLIENT_SECRET',
    'SMTP_PASSWORD',
    'SOME_SERVICE_TOKEN',
    'SERVICE_PRIVATE_KEY',
    'SERVICE_PRIVATEKEY',
    'AWS_CREDENTIALS',
    'SIGNING_KEY_PASSPHRASE',
  ])('does not serve %s to the browser even when it is on the allow-list', async (name) => {
    await expect(configWith('TOOLJET_HOST', name)).resolves.not.toHaveProperty(name);
  });

  it('still serves a non-secret variable from the allow-list', async () => {
    await expect(configWith('TOOLJET_HOST')).resolves.toMatchObject({ TOOLJET_HOST: 'value-of-TOOLJET_HOST' });
  });
});
