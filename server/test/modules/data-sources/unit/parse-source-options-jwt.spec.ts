import { DataSourcesUtilService } from '@modules/data-sources/util.service';

const TOKEN_ROW = { access_token: 'token', refresh_token: 'refresh' };

function makeService() {
  const service = Object.create(DataSourcesUtilService.prototype) as DataSourcesUtilService;
  const getUserTokenData = jest.fn().mockResolvedValue(TOKEN_ROW);
  (service as unknown as { getUserTokenData: jest.Mock }).getUserTokenData = getUserTokenData;
  return { service, getUserTokenData };
}

const parse = (service: DataSourcesUtilService, authType: string) =>
  service.parseSourceOptions(
    { auth_type: { value: authType }, multiple_auth_enabled: { value: true } },
    'org',
    'env',
    { id: 'user-1' } as Parameters<DataSourcesUtilService['parseSourceOptions']>[3],
    'dso-1'
  );

// The JWT form hides "Authentication required for all users", but a value saved in OAuth mode stays stored.
describe('parseSourceOptions with per-user login left on', () => {
  it('turns it off for JWT, so public apps are not refused', async () => {
    const { service } = makeService();

    expect(await parse(service, 'jwt')).toMatchObject({ auth_type: 'jwt', multiple_auth_enabled: false });
  });

  it('keeps it for OAuth and reads the token of that user', async () => {
    const { service, getUserTokenData } = makeService();

    expect(await parse(service, 'oauth2')).toMatchObject({
      multiple_auth_enabled: true,
      tokenData: [{ user_id: 'user-1', ...TOKEN_ROW }],
    });
    expect(getUserTokenData).toHaveBeenCalledWith('dso-1', 'user-1');
  });
});
