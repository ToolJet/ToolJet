/**
 * Rows saved with explicit ids (CSV upload, bulk upsert) must move the serial column's sequence, so the next
 * generated id is free.
 *
 * @group database
 */
import { INestApplication } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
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
import { InternalTable } from '@entities/internal_table.entity';
import { TooljetDbBulkUploadService } from '@modules/tooljet-db/services/tooljet-db-bulk-upload.service';
import { TooljetDbTableOperationsService } from '@modules/tooljet-db/services/tooljet-db-table-operations.service';
import { findTenantSchema } from 'src/helpers/tooljet_db.helper';

type Person = { id: number; name: string };

const SERIAL_ID_COLUMNS = [
  {
    column_name: 'id',
    data_type: 'serial',
    constraints_type: { is_primary_key: true, is_not_null: true, is_unique: true },
  },
  {
    column_name: 'name',
    data_type: 'character varying',
    constraints_type: { is_primary_key: false, is_not_null: false, is_unique: false },
  },
];

const TEXT_KEY_COLUMNS = [
  {
    column_name: 'code',
    data_type: 'character varying',
    constraints_type: { is_primary_key: true, is_not_null: true, is_unique: true },
  },
  SERIAL_ID_COLUMNS[1],
];

const EXISTING_PEOPLE: Person[] = [
  { id: 1, name: 'Aadi' },
  { id: 2, name: 'Aaku' },
  { id: 3, name: 'Aaru' },
];

describe('TooljetDb serial sequence sync', () => {
  let app: INestApplication;
  let orgId: string;
  let cookie: string[];
  let tooljetDb: DataSource;
  let tableCount = 0;

  const asAdmin = (req: request.Test) => req.set({ Cookie: cookie, 'tj-workspace-id': orgId });
  const http = () => request.agent(app.getHttpServer());

  /** Creates a table under a new name (a retried test cannot reuse one) and returns its names and logical id. */
  const createPeopleTable = async (columns: object[] = SERIAL_ID_COLUMNS) => {
    const tableName = `people_${++tableCount}`;
    const res = await asAdmin(http().post(`/api/tooljet-db/organizations/${orgId}/table`)).send({
      table_name: tableName,
      columns,
      foreign_keys: [],
    });
    expect(res.statusCode).toBe(201);

    const { id } = await getDefaultDataSource()
      .getRepository(InternalTable)
      .findOneByOrFail({ organizationId: orgId, tableName });
    const { relation } = await app.get(TooljetDbTableOperationsService).resolveTableById(orgId, id, undefined);
    return { tableName, tableId: id, physicalName: `"${findTenantSchema(orgId)}"."${relation.id}"` };
  };

  const uploadCsv = async (tableName: string, csv: string) => {
    const res = await asAdmin(
      http().post(`/api/tooljet-db/organizations/${orgId}/table/${tableName}/bulk-upload`)
    ).attach('file', Buffer.from(csv), 'people.csv');
    expect(res.statusCode).toBe(201);
  };

  /** Same statement "Add new row" ends in: no id given, so PostgreSQL takes one from the sequence. */
  const addRow = async (physicalName: string, name: string): Promise<number> => {
    const [row] = await tooljetDb.query(`INSERT INTO ${physicalName} (name) VALUES ($1) RETURNING id`, [name]);
    return row.id;
  };

  const people = (physicalName: string): Promise<Person[]> =>
    tooljetDb.query(`SELECT id, name FROM ${physicalName} ORDER BY id`);

  beforeAll(async () => {
    ({ app } = await initTestApp());
    tooljetDb = app.get<DataSource>(getDataSourceToken('tooljetDb'));

    // DDL commits on its own connection, so the rows it reads must commit too.
    await withRealTransactions(async () => {
      const admin = await createUser(app, { email: 'tjdb-serial-sync@tooljet.io', groups: ['admin', 'end-user'] });
      orgId = admin.organization.id;
      await ensureAppEnvironments(app, orgId);
      await app
        .get(TooljetDbTableOperationsService)
        .createTooljetDbTenantSchemaAndRole(orgId, getDefaultDataSource().manager);
      ({ tokenCookie: cookie } = await login(app, 'tjdb-serial-sync@tooljet.io'));
    });
  });

  afterAll(async () => {
    await withRealTransactions(async () => {
      await app.get(TooljetDbTableOperationsService).deleteTooljetDbTenantSchemaAndRole(orgId);
      await resetDB();
    });
    await closeTestApp(app);
  }, 60_000);

  it('should give a new row a free id after a CSV upload with ids', async () => {
    await withRealTransactions(async () => {
      const { tableName, physicalName } = await createPeopleTable();
      await uploadCsv(tableName, 'id,name\n1,Aadi\n2,Aaku\n3,Aaru\n');

      expect(await addRow(physicalName, 'Dev')).toBe(4);
    });
  });

  it('should give a new row a free id after a bulk upsert with ids', async () => {
    await withRealTransactions(async () => {
      const { tableId, physicalName } = await createPeopleTable();
      const result = await app
        .get(TooljetDbBulkUploadService)
        .bulkUpsertRowsWithPrimaryKey(EXISTING_PEOPLE, tableId, ['id'], orgId, undefined);
      expect(result).toMatchObject({ status: 'ok', inserted: 3 });

      expect(await addRow(physicalName, 'Dev')).toBe(4);
    });
  });

  it('should not overwrite existing rows when a later CSV leaves the id blank', async () => {
    await withRealTransactions(async () => {
      const { tableName, physicalName } = await createPeopleTable();
      await uploadCsv(tableName, 'id,name\n1,Aadi\n2,Aaku\n3,Aaru\n');
      await uploadCsv(tableName, 'id,name\n,Dev\n');

      expect(await people(physicalName)).toEqual([...EXISTING_PEOPLE, { id: 4, name: 'Dev' }]);
    });
  });

  it('should move an unused sequence when the only uploaded id is 1', async () => {
    await withRealTransactions(async () => {
      const { tableName, physicalName } = await createPeopleTable();
      await uploadCsv(tableName, 'id,name\n1,Aadi\n');

      expect(await addRow(physicalName, 'Dev')).toBe(2);
    });
  });

  it('should not move the sequence back when it is ahead of the uploaded ids', async () => {
    await withRealTransactions(async () => {
      const { tableName, physicalName } = await createPeopleTable();
      await tooljetDb.query(`SELECT setval(pg_get_serial_sequence($1, 'id'), 100)`, [physicalName]);
      await uploadCsv(tableName, 'id,name\n50,Aadi\n');

      expect(await addRow(physicalName, 'Dev')).toBe(101);
    });
  });

  it('should keep generating ids when the CSV has no id column', async () => {
    await withRealTransactions(async () => {
      const { tableName, physicalName } = await createPeopleTable();
      await uploadCsv(tableName, 'name\nAadi\nAaku\n');

      expect(await addRow(physicalName, 'Dev')).toBe(3);
    });
  });

  it('should upload to a table without a serial column', async () => {
    await withRealTransactions(async () => {
      const { tableName, physicalName } = await createPeopleTable(TEXT_KEY_COLUMNS);
      await uploadCsv(tableName, 'code,name\nA1,Aadi\n');

      expect(await tooljetDb.query(`SELECT code, name FROM ${physicalName}`)).toEqual([{ code: 'A1', name: 'Aadi' }]);
    });
  });
});
