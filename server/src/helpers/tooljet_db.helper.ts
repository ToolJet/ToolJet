import { EncryptionService } from '@modules/encryption/service';
import { tooljetDbOrmconfig } from 'ormconfig';
import { OrganizationTjdbConfigurations } from 'src/entities/organization_tjdb_configurations.entity';
import { EntityManager, DataSource, QueryRunner } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import { getTooljetEdition } from '@helpers/utils.helper';
import { TOOLJET_EDITIONS } from '@modules/app/constants';
import * as crypto from 'crypto';
import { Parser as SqlParser } from 'node-sql-parser/build/postgresql';

/**
 * The connection URL with its login replaced. The Postgres driver reads the login from the URL (user
 * part or query parameters) and lets it win over `username` and `password`, so those alone change nothing.
 */
function connectionUrlWithLogin(connectionUrl: string, dbUser: string, password: string): string {
  const login = `${encodeURIComponent(dbUser)}:${encodeURIComponent(password)}@`;
  return connectionUrl
    .replace(/([?&])(?:user|password)=[^&#]*/g, '$1')
    .replace(/^([^:]+:\/\/)(?:[^/?#]*@)?/, (_match, scheme: string) => `${scheme}${login}`);
}

/**
 * Creates a custom tooljet database connection using a tenant user, for the respective workspace.
 *
 * NOTE: Make sure to destroy the initialized database connection.
 *
 * @param password - Tenant users password.
 * @param dbUser - Provide the role ID that has been created for the respective workspace with restricted access.
 * @param dbSchema - Each workspace will have its own schema. Provide the name of the schema associated with the respective workspace.
 *
 * @returns - Returns a custom Tooljet database connection once the initialization is complete, along with Entity manager.
 */
export async function createTooljetDatabaseConnection(
  password: string,
  dbUser: string,
  dbSchema: string
): Promise<{ tooljetDbTenantConnection: DataSource; tooljetDbTenantManager: EntityManager }> {
  const { url: connectionUrl } = tooljetDbOrmconfig as { url?: string };
  const tooljetDbTenantConnection = new DataSource({
    ...tooljetDbOrmconfig,
    // With SQL mode off workspaces have no role of their own, so the URL keeps its login.
    ...(connectionUrl && !isSQLModeDisabled() && { url: connectionUrlWithLogin(connectionUrl, dbUser, password) }),
    schema: dbSchema,
    username: dbUser,
    password: password,
    name: `${dbSchema}_${uuidv4()}`,
    extra: {
      ...tooljetDbOrmconfig.extra,
      idleTimeoutMillis: 10000,
      max: 2,
      allowExitOnIdle: true,
    },
  } as any);

  await tooljetDbTenantConnection.initialize();
  const tooljetDbTenantManager = tooljetDbTenantConnection.createEntityManager();
  return { tooljetDbTenantConnection, tooljetDbTenantManager };
}

export async function decryptTooljetDatabasePassword(password: string) {
  if (isSQLModeDisabled()) {
    return process.env.TOOLJET_DB_PASS;
  }

  const encryptionService = new EncryptionService();
  const decryptedvalue = await encryptionService.decryptColumnValue(
    'organization_tjdb_configurations',
    'pg_password',
    password
  );
  return decryptedvalue;
}

export async function encryptTooljetDatabasePassword(password: string) {
  const encryptionService = new EncryptionService();
  const encryptedValue = await encryptionService.encryptColumnValue(
    'organization_tjdb_configurations',
    'pg_password',
    password
  );
  return encryptedValue;
}

export function findTenantSchema(organisationId: string): string {
  if (isSQLModeDisabled()) {
    return 'public';
  }

  return `workspace_${organisationId}`;
}

// TODO: Cloud TJDB SQL mode is disabled: Use public schema for cloud edition
// This is because Postgrest doesn't handle loading large amount of schemas in memory
// We need to migrate to use Table based access control instead of schema based access control
export function isSQLModeDisabled(): boolean {
  return process.env.TJDB_SQL_MODE_DISABLE === 'true' || getTooljetEdition() === TOOLJET_EDITIONS.Cloud;
}

export function concatSchemaAndTableName(schema: string, tableName: string) {
  return `${schema}` + '.' + `${tableName}`;
}

/**
 * Creates a new role for a tenant user that only allows them to log in to the database at the start.
 * The ROLE which is to be created will not have access to CREATE database.
 * After creating a new role, permission to connect to the database will be granted.
 *
 * @param tooljetDbTransactionManager - Transaction manager from Entity manager should be used
 * @param dbUser - name of the ROLE to be created for a workspace.
 * @param password - Enrypted password for the ROLE.
 * @param dbName - The database where the ROLE will be granted CONNECT access.
 */
export async function createNewTjdbRole(
  tooljetDbTransactionManager: EntityManager,
  dbUser: string,
  password: string,
  dbName: string
) {
  await tooljetDbTransactionManager.query(`CREATE ROLE "${dbUser}" WITH LOGIN NOCREATEDB PASSWORD '${password}'`);
  await tooljetDbTransactionManager.query(`GRANT CONNECT ON DATABASE "${dbName}" TO "${dbUser}"`);
}

/**
 * Creates a new 'SCHEMA' first, and then grants 'USAGE' privilege on 'SCHEMA' to the tenant role.
 *
 * @param tooljetDbTransactionManager
 * @param dbSchema - SCHEMA name for the new workspace.
 * @param dbUser - new ROLE which got created must be passed here.
 */
export async function createAndGrantSchemaPrivilege(
  tooljetDbTransactionManager: EntityManager,
  dbSchema: string,
  dbUser: string
) {
  await tooljetDbTransactionManager.query(`CREATE SCHEMA "${dbSchema}"`);
  await tooljetDbTransactionManager.query(`GRANT USAGE ON SCHEMA "${dbSchema}" TO "${dbUser}"`);
  await tooljetDbTransactionManager.query(`ALTER USER "${dbUser}" SET SEARCH_PATH TO "${dbSchema}"`);
}

/**
 * A function that grants 'SELECT' and 'USAGE' privileges to Sequences that are already present in the Workspace,
 *  and new Sequences that will be created to the TENANT ROLE.
 *
 * @param tooljetDbTransactionManager
 * @param dbSchema - SCHEMA name of the workspace.
 * @param dbUser - Tenant ROLE
 * @param adminUser - ToolJet database user, which is used to connect to database initially, Not the TENANT user.
 */
export async function grantSequencePrivilege(
  tooljetDbTransactionManager: EntityManager,
  dbSchema: string,
  dbUser: string,
  adminUser: string
) {
  // Access to Existing Sequence:
  await tooljetDbTransactionManager.query(
    `GRANT SELECT, USAGE ON ALL SEQUENCES IN SCHEMA "${dbSchema}" TO "${dbUser}"`
  );
  // Access to Future Sequence
  await tooljetDbTransactionManager.query(
    `ALTER DEFAULT PRIVILEGES FOR ROLE "${adminUser}" IN SCHEMA "${dbSchema}" GRANT USAGE, SELECT ON SEQUENCES TO "${dbUser}"`
  );
}

/**
 * A function that grants 'INSERT', 'SELECT', 'UPDATE', 'DELETE' privileges to 'Tables' that are already present in the Workspace,
 *  and new 'Tables' that will be created in future, to the TENANT ROLE.
 *
 * NOTE: In the statement " ALTER DEFAULT PRIVILEGES FOR ROLE "${adminUser}" " we passed a adminUser because, the user we pass here must be the owner of the SCHEMA.
 *
 * @param tooljetDbTransactionManager
 * @param dbSchema
 * @param dbUser
 * @param adminUser
 */
export async function createAndGrantTablePrivilege(
  tooljetDbTransactionManager: EntityManager,
  dbSchema: string,
  dbUser: string,
  adminUser: string
) {
  // EXISTING TABLES
  await tooljetDbTransactionManager.query(
    `GRANT INSERT, SELECT, UPDATE, DELETE ON ALL TABLES IN SCHEMA "${dbSchema}" TO "${dbUser}"`
  );
  // NEW TABLES
  await tooljetDbTransactionManager.query(
    `ALTER DEFAULT PRIVILEGES FOR ROLE "${adminUser}" IN SCHEMA "${dbSchema}" GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO "${dbUser}"`
  );
}

/**
 * Transfers ownership of a just-created physical table to the workspace's own tenant role.
 * Postgres requires table ownership (not a grantable privilege) to run ALTER TABLE DDL, so raw SQL
 * migration steps (which run as the tenant role) need this at every place a table is physically
 * created. No lasting schema-level grant, no membership change - see `alterOwnerToTenant`.
 */
export async function transferTableOwnershipToTenant(
  queryRunner: QueryRunner,
  dbSchema: string,
  tableId: string,
  dbUser: string
) {
  await alterOwnerToTenant(
    queryRunner,
    dbSchema,
    `ALTER TABLE "${dbSchema}"."${tableId}" OWNER TO "${dbUser}"`,
    dbUser
  );
}

/**
 * Same as `transferTableOwnershipToTenant`, for a sequence a tenant-owned table links to.
 * `sequenceName` is already schema-qualified and quoted.
 */
export async function transferSequenceOwnershipToTenant(
  queryRunner: QueryRunner,
  dbSchema: string,
  sequenceName: string,
  dbUser: string
) {
  await alterOwnerToTenant(queryRunner, dbSchema, `ALTER SEQUENCE ${sequenceName} OWNER TO "${dbUser}"`, dbUser);
}

async function alterOwnerToTenant(queryRunner: QueryRunner, dbSchema: string, alterOwner: string, dbUser: string) {
  // A workspace onboarded before per-tenant roles existed (or while SQL mode was disabled, then
  // later enabled) has no tenant role - `isSQLModeDisabled()` alone doesn't catch that case. Skip
  // rather than hard-fail a create_table/promote/replay that used to succeed for such a workspace.
  const [role] = await queryRunner.query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [dbUser]);
  if (!role) return;

  // A non-superuser (every managed Postgres) may only hand an object to a role that has CREATE on
  // its schema, and tenant roles hold USAGE only. Grant CREATE for this one statement and revoke it
  // in the same transaction, so the tenant can never create tables of its own. Callers on a
  // non-transactional runner (migration B) get a transaction here, so a failed ALTER can't leave
  // the grant behind. The lock serializes concurrent grants on one schema, which Postgres otherwise
  // rejects with "tuple concurrently updated".
  const ownTransaction = !queryRunner.isTransactionActive;
  if (ownTransaction) await queryRunner.startTransaction();
  try {
    await queryRunner.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`tjdb-owner-grant:${dbSchema}`]);
    const [{ can_create: canCreate }] = await queryRunner.query(
      `SELECT has_schema_privilege($1, $2, 'CREATE') AS can_create`,
      [dbUser, dbSchema]
    );
    if (!canCreate) await queryRunner.query(`GRANT CREATE ON SCHEMA "${dbSchema}" TO "${dbUser}"`);
    await queryRunner.query(alterOwner);
    if (!canCreate) await queryRunner.query(`REVOKE CREATE ON SCHEMA "${dbSchema}" FROM "${dbUser}"`);
    if (ownTransaction) await queryRunner.commitTransaction();
  } catch (error) {
    if (ownTransaction) await queryRunner.rollbackTransaction();
    throw error;
  }
}

export async function updatePasswordToOrganizationTable(
  entityManager: EntityManager,
  workspaceId: string,
  tjdbWorkspaceSchemaPassword: string,
  pgUser: string
) {
  await entityManager.insert(OrganizationTjdbConfigurations, {
    organizationId: workspaceId,
    pgUser: pgUser,
    pgPassword: tjdbWorkspaceSchemaPassword,
  });
}

export async function grantTenantRoleToTjdbAdminRole(
  tooljetDbTransactionManager: EntityManager,
  dbUser: string,
  adminUser: string
) {
  await tooljetDbTransactionManager.query(`GRANT "${dbUser}" TO "${adminUser}"`);
}

export async function syncTenantSchemaWithPostgrest(tooljetDbTransactionManager: EntityManager, tooljetDbUser: string) {
  await tooljetDbTransactionManager.query(`CREATE SCHEMA IF NOT EXISTS postgrest`);
  await tooljetDbTransactionManager.query(`GRANT USAGE ON SCHEMA postgrest to "${tooljetDbUser}"`);
  await tooljetDbTransactionManager.query(`create or replace function postgrest.pre_config()
        returns void as $$
        select
            set_config('pgrst.db_schemas', string_agg(nspname, ','), true)
        from pg_namespace
        where nspname like 'workspace_%';
        $$ language sql;`);
  await tooljetDbTransactionManager.query("NOTIFY pgrst, 'reload schema'");
}

export async function revokeAccessToPublicSchema(dbName: string) {
  const tooljetDbConnection = new DataSource({
    ...tooljetDbOrmconfig,
    name: 'revokeAccessFromPublicSchemaMigration',
  } as any);

  await tooljetDbConnection.initialize();
  const tooljetDbQueryRunner = await tooljetDbConnection.createQueryRunner();

  await tooljetDbQueryRunner.query(`REVOKE ALL ON DATABASE "${dbName}" FROM PUBLIC;`);
  await tooljetDbQueryRunner.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC;`);
  await tooljetDbQueryRunner.query(`REVOKE ALL ON SCHEMA information_schema FROM PUBLIC;`);
  await tooljetDbQueryRunner.query(`ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;`);

  await tooljetDbConnection.destroy();
}
/**
 * Helper function to modify error object, if error occured in tooljet database.
 * We are using 'PostgrestError' Class to customize tooljet database error, it requires KEY - 'details' from 'driverError'. In few scenarios the KEY is - 'detail' not 'details'.
 * To modify that we are using this helper function
 *
 * @param error - Pass the error object from tooljet database.
 * @returns - Modified error object
 */
export function modifyTjdbErrorObject(error) {
  if (error.detail) error['details'] = error.detail;
  return error;
}

/**
 * Validates the JSONB column value. We only allow valid JSON values to be added in the JSONB column.
 * @param jsonbColumnList - jsonb column list
 * @param inputValues - Values to be created or updated ( Object )
 * @returns - Column names with invalid JSON data.
 */
export function validateTjdbJSONBColumnInputs(jsonbColumnList: Array<string>, inputValues) {
  const body = { ...inputValues };
  const inValidValueColumnsList = [];

  Object.entries(inputValues).forEach(([key, value]) => {
    if (jsonbColumnList.includes(key)) {
      try {
        const parsedValue = typeof value === 'string' ? JSON.parse(value) : value;
        const isJson =
          typeof parsedValue === 'object' &&
          parsedValue !== null &&
          !Array.isArray(parsedValue) &&
          Object.prototype.toString.call(parsedValue) === '[object Object]';

        if (isJson || Array.isArray(parsedValue) || value === null) {
          body[key] = parsedValue;
        } else {
          inValidValueColumnsList.push(key);
        }
      } catch {
        inValidValueColumnsList.push(key);
      }
    }
  });
  return { inValidValueColumnsList, updatedRequestBody: body };
}

export function generateTJDBPasswordForRole(length = 30) {
  const uppercase = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const lowercase = 'abcdefghijklmnopqrstuvwxyz';
  const numbers = '0123456789';
  const symbols = '!@#$%^&*()-_=+[]{};:,.<>?/';

  const allChars = uppercase + lowercase + numbers + symbols;

  const mandatoryChars = [
    uppercase[Math.floor(Math.random() * uppercase.length)],
    lowercase[Math.floor(Math.random() * lowercase.length)],
    numbers[Math.floor(Math.random() * numbers.length)],
    symbols[Math.floor(Math.random() * symbols.length)],
  ];

  // Fill the rest securely
  console.log(Array.from(crypto.randomBytes(length - mandatoryChars.length)));
  const remaining = Array.from(crypto.randomBytes(length - mandatoryChars.length)).map(
    (b) => allChars[b % allChars.length]
  );

  // Combine and shuffle
  const passwordArray = mandatoryChars.concat(remaining);

  for (let i = passwordArray.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [passwordArray[i], passwordArray[j]] = [passwordArray[j], passwordArray[i]];
  }

  return passwordArray.join('');
}

// Table names a SQL-mode ToolJet Database query reads or writes. The saved SQL still holds its
// {{ }} bindings, so each one becomes a literal before parsing.
// ponytail: a query whose table name is itself a binding cannot be resolved here and is skipped.
export function tableNamesInSqlQuery(options: { operation?: string; sql_execution?: { sqlQuery?: string } }): string[] {
  const sqlQuery = options?.operation === 'sql_execution' ? options.sql_execution?.sqlQuery : undefined;
  if (!sqlQuery) return [];
  try {
    const { tableList } = new SqlParser().parse(sqlQuery.replace(/\{\{[\s\S]*?\}\}/g, '0'));
    // tableList entries are `<statement>::<schema>::<table>`
    return tableList.map((entry) => entry.split('::')[2]).filter(Boolean);
  } catch {
    return [];
  }
}
