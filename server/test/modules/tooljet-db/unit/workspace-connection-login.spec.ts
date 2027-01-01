import { DataSource } from 'typeorm';

/** @group database */

// The connection URL carries the ToolJet Database user's login. Workspace connections log in as the
// workspace's own role, whose search_path finds the workspace's tables.
describe('Workspace connections when TOOLJET_DB_URL is set', () => {
  const suffix = Math.random().toString(36).slice(2, 10);
  const workspaceRole = `user_${suffix}`;
  const workspacePassword = 'p@ss/w#rd?&$1%';
  const originalUrl = process.env.TOOLJET_DB_URL;
  const originalSqlModeDisable = process.env.TJDB_SQL_MODE_DISABLE;

  let admin: DataSource;
  let adminRole: string;
  let adminPassword: string;
  let address: string;

  const loginWithUrl = async (url: string): Promise<string> => {
    process.env.TOOLJET_DB_URL = url;
    jest.resetModules();
    const { createTooljetDatabaseConnection } = await import('@helpers/tooljet_db.helper');
    const { tooljetDbTenantConnection } = await createTooljetDatabaseConnection(
      workspacePassword,
      workspaceRole,
      'public'
    );
    try {
      const [row] = await tooljetDbTenantConnection.query('SELECT current_user AS login');
      return row.login;
    } finally {
      await tooljetDbTenantConnection.destroy();
    }
  };

  // The test server has no TLS, so a connection that loses `sslmode=disable` fails.
  const urlWithLogin = () => `postgres://${adminRole}:${adminPassword}@${address}?sslmode=disable`;

  beforeAll(async () => {
    delete process.env.TOOLJET_DB_URL;
    delete process.env.TJDB_SQL_MODE_DISABLE;
    jest.resetModules();
    const { tooljetDbOrmconfig } = await import('ormconfig');
    const options = tooljetDbOrmconfig as Record<'host' | 'database' | 'username' | 'password', string> & {
      port: number;
    };
    adminRole = options.username;
    adminPassword = encodeURIComponent(options.password ?? '');
    address = `${options.host}:${options.port}/${options.database}`;

    admin = new DataSource({ ...tooljetDbOrmconfig, name: `workspace-login-${suffix}` } as never);
    await admin.initialize();
    await admin.query(`CREATE ROLE "${workspaceRole}" LOGIN NOSUPERUSER PASSWORD '${workspacePassword}'`);
    await admin.query(`GRANT CONNECT ON DATABASE "${options.database}" TO "${workspaceRole}"`);
  });

  afterEach(() => {
    delete process.env.TJDB_SQL_MODE_DISABLE;
  });

  afterAll(async () => {
    await admin.query(`DROP OWNED BY "${workspaceRole}"`);
    await admin.query(`DROP ROLE IF EXISTS "${workspaceRole}"`);
    await admin.destroy();
    if (originalUrl === undefined) delete process.env.TOOLJET_DB_URL;
    else process.env.TOOLJET_DB_URL = originalUrl;
    if (originalSqlModeDisable !== undefined) process.env.TJDB_SQL_MODE_DISABLE = originalSqlModeDisable;
  });

  it("should log in as the workspace's role, not as the login in the URL", async () => {
    expect(await loginWithUrl(urlWithLogin())).toBe(workspaceRole);
  });

  it("should log in as the workspace's role when the URL passes its login as query parameters", async () => {
    const url = `postgres://${address}?user=${adminRole}&password=${adminPassword}&sslmode=disable`;

    expect(await loginWithUrl(url)).toBe(workspaceRole);
  });

  it('should keep the login in the URL when SQL mode is off, where workspaces have no role', async () => {
    process.env.TJDB_SQL_MODE_DISABLE = 'true';

    expect(await loginWithUrl(urlWithLogin())).toBe(adminRole);
  });
});
