/**
 * A boolean column default sent as a JSON boolean (true / false) is stored as that default,
 * the same as the 'true' / 'false' string the table editor sends.
 *
 * @group database
 */
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import {
  createUser,
  ensureAppEnvironments,
  initTestApp,
  login,
  closeTestApp,
  getDefaultDataSource,
  resetDB,
  withRealTransactions,
} from 'test-helper';
import { TooljetDbTableOperationsService } from '@modules/tooljet-db/services/tooljet-db-table-operations.service';

const NO_CONSTRAINTS = { is_not_null: false, is_primary_key: false, is_unique: false };
const ID_COLUMN = {
  column_name: 'id',
  data_type: 'serial',
  constraints_type: { is_primary_key: true, is_not_null: true, is_unique: true },
};

describe('TooljetDb boolean column default', () => {
  let app: INestApplication;
  let orgId: string;
  let cookie: string[];

  const asAdmin = (req: request.Test) => req.set({ Cookie: cookie, 'tj-workspace-id': orgId });
  const http = () => request.agent(app.getHttpServer());

  const createTable = async (table_name: string, columns: object[]) =>
    asAdmin(http().post(`/api/tooljet-db/organizations/${orgId}/table`)).send({
      table_name,
      columns: [ID_COLUMN, ...columns],
      foreign_keys: [],
    });

  const columnDefault = async (tableName: string, columnName: string) => {
    const res = await asAdmin(http().get(`/api/tooljet-db/organizations/${orgId}/table/${tableName}`)).expect(200);
    return res.body.result.columns.find((column) => column.column_name === columnName)?.column_default;
  };

  beforeAll(async () => {
    ({ app } = await initTestApp());

    // DDL commits on its own connection, so the rows it reads must commit too.
    await withRealTransactions(async () => {
      const admin = await createUser(app, { email: 'tjdb-boolean-default@tooljet.io', groups: ['admin', 'end-user'] });
      orgId = admin.organization.id;
      await ensureAppEnvironments(app, orgId);
      await app
        .get(TooljetDbTableOperationsService)
        .createTooljetDbTenantSchemaAndRole(orgId, getDefaultDataSource().manager);
      ({ tokenCookie: cookie } = await login(app, 'tjdb-boolean-default@tooljet.io'));
    });
  });

  afterAll(async () => {
    await withRealTransactions(async () => {
      await app.get(TooljetDbTableOperationsService).deleteTooljetDbTenantSchemaAndRole(orgId);
      await resetDB();
    });
    await closeTestApp(app);
  }, 60_000);

  describe('POST /api/tooljet-db/organizations/:organizationId/table', () => {
    it.each([
      ['create_bool_true', true, 'true'],
      ['create_bool_false', false, 'false'],
      ['create_bool_string_true', 'true', 'true'],
      ['create_bool_string_false', 'false', 'false'],
    ])('%s: should store the default %p as %s', async (tableName, columnDefault_, expected) => {
      await withRealTransactions(async () => {
        const res = await createTable(tableName, [
          { column_name: 'is_active', data_type: 'boolean', column_default: columnDefault_, constraints_type: {} },
        ]);

        expect(res.statusCode).toBe(201);
        expect(await columnDefault(tableName, 'is_active')).toBe(expected);
      });
    });
  });

  describe('POST /api/tooljet-db/organizations/:organizationId/table/:tableName/column', () => {
    it.each([
      ['add_bool_true', true, 'true'],
      ['add_bool_false', false, 'false'],
    ])('%s: should add the column with the default %p as %s', async (tableName, columnDefault_, expected) => {
      await withRealTransactions(async () => {
        await createTable(tableName, []).then((res) => expect(res.statusCode).toBe(201));

        const res = await asAdmin(http().post(`/api/tooljet-db/organizations/${orgId}/table/${tableName}/column`)).send(
          {
            column: {
              column_name: 'is_active',
              data_type: 'boolean',
              column_default: columnDefault_,
              constraints_type: NO_CONSTRAINTS,
            },
          }
        );

        expect(res.statusCode).toBe(201);
        expect(await columnDefault(tableName, 'is_active')).toBe(expected);
      });
    });
  });

  describe('PATCH /api/tooljet-db/organizations/:organizationId/table/:tableName/column', () => {
    it.each([
      ['edit_bool_to_true', 'false', true, 'true'],
      ['edit_bool_to_false', 'true', false, 'false'],
    ])('%s: should change the default from %p to %p', async (tableName, startDefault, newDefault, expected) => {
      await withRealTransactions(async () => {
        await createTable(tableName, [
          { column_name: 'is_active', data_type: 'boolean', column_default: startDefault, constraints_type: {} },
        ]).then((res) => expect(res.statusCode).toBe(201));

        const res = await asAdmin(
          http().patch(`/api/tooljet-db/organizations/${orgId}/table/${tableName}/column`)
        ).send({
          column: {
            column_name: 'is_active',
            data_type: 'boolean',
            column_default: newDefault,
            constraints_type: NO_CONSTRAINTS,
          },
        });

        expect(res.statusCode).toBe(200);
        expect(await columnDefault(tableName, 'is_active')).toBe(expected);
      });
    });
  });
});
