/**
 * A column default is stored exactly as the user typed it: text with quotes in it becomes that text,
 * and a value that is not valid for the column's type is refused.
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
import { getEntityManagerToken } from '@nestjs/typeorm';
import { EntityManager } from 'typeorm';
import { TooljetDbTableOperationsService } from '@modules/tooljet-db/services/tooljet-db-table-operations.service';

const QUOTED_TEXT = "O'Brien's default";

describe('TooljetDb column defaults', () => {
  let app: INestApplication;
  let orgId: string;
  let cookie: string[];
  let tjdb: EntityManager;

  const createTable = (table_name: string, column: Record<string, unknown>) =>
    request
      .agent(app.getHttpServer())
      .post(`/api/tooljet-db/organizations/${orgId}/table`)
      .set({ Cookie: cookie, 'tj-workspace-id': orgId })
      .send({
        table_name,
        columns: [
          {
            column_name: 'id',
            data_type: 'serial',
            constraints_type: { is_primary_key: true, is_not_null: true, is_unique: true },
          },
          { constraints_type: {}, ...column },
        ],
        foreign_keys: [],
      });

  // The DDL commits on the TJDB connection, outside the suite transaction.
  const createTableForReal = async (table_name: string, column: Record<string, unknown>) => {
    let res: request.Response;
    await withRealTransactions(async () => {
      res = await createTable(table_name, column);
    });
    return res;
  };

  beforeAll(async () => {
    ({ app } = await initTestApp());
    tjdb = app.get<EntityManager>(getEntityManagerToken('tooljetDb'));

    await withRealTransactions(async () => {
      const admin = await createUser(app, {
        email: 'tjdb-column-defaults@tooljet.io',
        groups: ['admin', 'end-user'],
      });
      orgId = admin.organization.id;
      await ensureAppEnvironments(app, orgId);
      await app
        .get(TooljetDbTableOperationsService)
        .createTooljetDbTenantSchemaAndRole(orgId, getDefaultDataSource().manager);
      // Committed too: each request below runs after withRealTransactions rolls the suite transaction back.
      ({ tokenCookie: cookie } = await login(app, 'tjdb-column-defaults@tooljet.io'));
    });
  });

  afterAll(async () => {
    await withRealTransactions(async () => {
      await app.get(TooljetDbTableOperationsService).deleteTooljetDbTenantSchemaAndRole(orgId);
      await resetDB();
    });
    await closeTestApp(app);
  }, 60_000);

  describe('POST /api/tooljet-db/organizations/:organizationId/table | column default', () => {
    it('should store a varchar default containing quotes as that exact text', async () => {
      const res = await createTableForReal('default_varchar', {
        column_name: 'name',
        data_type: 'character varying',
        column_default: QUOTED_TEXT,
      });

      expect(res.statusCode).toBe(201);
      const [column] = await tjdb.query(
        `SELECT column_default FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND column_name = 'name'`,
        [`workspace_${orgId}`, res.body.result.id]
      );
      expect(column.column_default).toBe(`'O''Brien''s default'::character varying`);
    });

    it('should refuse a timestamp default that is not a timestamp', async () => {
      const res = await createTableForReal('default_timestamp', {
        column_name: 'created_on',
        data_type: 'timestamp with time zone',
        column_default: QUOTED_TEXT,
      });

      expect(res.statusCode).not.toBe(201);
    });
  });
});
