/**
 * Column names, types, defaults and foreign keys are validated on every way into a table definition,
 * and a refused value is reported as a 400 naming what is wrong.
 *
 * @group database
 */
import { BadRequestException, INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import {
  createUser,
  ensureAppEnvironments,
  initTestApp,
  login,
  closeTestApp,
  getDefaultDataSource,
  getTooljetDbDataSource,
  resetDB,
  withRealTransactions,
} from 'test-helper';
import { TooljetDbTableOperationsService } from '@modules/tooljet-db/services/tooljet-db-table-operations.service';

const pk = {
  column_name: 'id',
  data_type: 'integer',
  constraints_type: { is_primary_key: true, is_not_null: true, is_unique: false },
};
const column = (column_name: string, data_type: string, column_default?: unknown) => ({
  column_name,
  data_type,
  ...(column_default !== undefined && { column_default }),
  constraints_type: { is_primary_key: false, is_not_null: false, is_unique: false },
});
const foreignKey = (overrides: Record<string, unknown> = {}) => ({
  column_names: ['pid'],
  referenced_table_name: 'parent',
  referenced_column_names: ['id'],
  on_delete: 'NO ACTION',
  on_update: 'NO ACTION',
  ...overrides,
});

const DEFAULT_ERROR = /Invalid default value for column/;
const NAME_ERROR = /column name/i;

describe('TooljetDb column definition validation', () => {
  let app: INestApplication;
  let orgId: string;
  let cookie: string[];
  const ids: Record<string, string> = {};

  const send = (method: 'post' | 'patch' | 'put' | 'delete', path: string, body: unknown) =>
    request
      .agent(app.getHttpServer())
      [method](path)
      .set({ Cookie: cookie, 'tj-workspace-id': orgId })
      .send(body as object);
  const url = (suffix = '') => `/api/tooljet-db/organizations/${orgId}/table${suffix}`;
  const createTable = (table_name: string, columns: unknown[], foreign_keys: unknown[] = []) =>
    send('post', url(), { table_name, columns: [pk, ...columns], foreign_keys });
  const importTable = (table_name: string, columns: unknown[], foreign_keys: unknown[] = []) =>
    send('post', '/api/v2/resources/import', {
      organization_id: orgId,
      tooljet_version: '3.21.0-lts',
      app: [],
      tooljet_database: [
        {
          id: randomUUID(),
          table_name,
          schema: {
            columns: [pk, ...columns],
            foreign_keys: foreign_keys.map((key) => ({
              ...(key as object),
              constraint_name: 'k',
              referenced_table_id: ids.parent,
            })),
          },
        },
      ],
    });
  // Skips the request DTOs, as replaying a stored migration does.
  const perform = (action: string, params: unknown) =>
    app.get(TooljetDbTableOperationsService).perform(orgId, action, params, undefined);

  const refused = async (pending: PromiseLike<request.Response>, message: RegExp) => {
    const res = await pending;
    expect({ status: res.status, message: String(res.body.message) }).toEqual({
      status: 400,
      message: expect.stringMatching(message),
    });
  };
  const refusedCall = async (pending: Promise<unknown>, message: RegExp | string) => {
    const error = await pending.then(
      () => undefined,
      (reason) => reason
    );
    expect(error).toBeInstanceOf(BadRequestException);
    expect(error.message).toMatch(message);
  };
  const columnsOf = async (tableName: string): Promise<Record<string, string>> => {
    const rows = await getTooljetDbDataSource().query(
      `SELECT column_name, column_default FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = $2`,
      [`workspace_${orgId}`, ids[tableName]]
    );
    return Object.fromEntries(rows.map((row) => [row.column_name, row.column_default]));
  };
  const seedTable = async (name: string, columns: unknown[], foreign_keys: unknown[] = []) => {
    const res = await createTable(name, columns, foreign_keys).expect(201);
    ids[name] = res.body.result.id;
  };
  // What a refusal must leave as it was: the table's columns, its migrations and its stored settings.
  const stateOf = async (tableName: string) => ({
    columns: await columnsOf(tableName),
    migrations: await getDefaultDataSource().query(
      'SELECT id FROM internal_table_migrations WHERE internal_table_id = $1 ORDER BY id',
      [ids[tableName]]
    ),
    relations: await getDefaultDataSource().query(
      'SELECT id, configurations FROM internal_table_relations WHERE internal_table_id = $1 ORDER BY id',
      [ids[tableName]]
    ),
  });
  const itCommitted = (title: string, body: () => Promise<void>) => it(title, () => withRealTransactions(body));

  beforeAll(async () => {
    ({ app } = await initTestApp());
    await withRealTransactions(async () => {
      const admin = await createUser(app, { email: 'tjdb-definitions@tooljet.io', groups: ['admin', 'end-user'] });
      orgId = admin.organization.id;
      await ensureAppEnvironments(app, orgId);
      await app
        .get(TooljetDbTableOperationsService)
        .createTooljetDbTenantSchemaAndRole(orgId, getDefaultDataSource().manager);
      ({ tokenCookie: cookie } = await login(app, 'tjdb-definitions@tooljet.io'));
      await seedTable('parent', [column('code', 'integer')]);
      await seedTable('child', [column('pid', 'integer'), column('note', 'character varying'), column('doc', 'jsonb')]);
      await seedTable('linked', [column('pid', 'integer')], [foreignKey()]);
    });
  });

  afterAll(async () => {
    // The tables were committed for real; remove them so later suites don't see this workspace.
    await withRealTransactions(async () => {
      await app.get(TooljetDbTableOperationsService).deleteTooljetDbTenantSchemaAndRole(orgId);
      await resetDB();
    });
    await closeTestApp(app);
  }, 60_000);

  describe('POST table | create a table', () => {
    itCommitted('refuses a foreign key column name with a quote', async () => {
      await refused(createTable('r1', [column('pid', 'integer')], [foreignKey({ column_names: ['p"d'] })]), NAME_ERROR);
    });

    itCommitted('refuses a referenced column name with a quote', async () => {
      const keys = [foreignKey({ referenced_column_names: ['i"d'] })];
      await refused(createTable('r2', [column('pid', 'integer')], keys), NAME_ERROR);
    });

    itCommitted('refuses a text default with a single quote', async () => {
      await refused(createTable('r3', [column('cc', 'character varying', `O'Brien`)]), DEFAULT_ERROR);
    });

    itCommitted('refuses a timestamp default with a single quote', async () => {
      await refused(createTable('r4', [column('cc', 'timestamp with time zone', `o'clock`)]), DEFAULT_ERROR);
    });

    itCommitted('refuses a jsonb default key with a single quote', async () => {
      await refused(createTable('r5', [column('cc', 'jsonb', { [`it's`]: 1 })]), DEFAULT_ERROR);
    });

    itCommitted('keeps accepting valid defaults', async () => {
      await seedTable('valid', [
        column('quoted', 'character varying', `it''s`),
        column('unicode', 'character varying', 'a\\b é'),
        column('empty', 'character varying', ''),
        column('doc', 'jsonb', { a: `it's "quoted"` }),
        column('negative', 'integer', '-5'),
        column('exponent', 'double precision', '1.5e-7'),
        column('flag', 'boolean', 'true'),
        column('seen_at', 'timestamp with time zone', '2024-01-01 10:00:00+00'),
      ]);
      const defaults = await columnsOf('valid');
      expect(defaults).toMatchObject({
        quoted: `'it''s'::character varying`,
        unicode: `'a\\b é'::character varying`,
        empty: `''::character varying`,
        doc: expect.stringContaining(`it''s`),
        negative: expect.stringContaining('-5'),
        exponent: expect.stringMatching(/0\.00000015|1\.5e-0?7/),
        flag: 'true',
        seen_at: expect.stringContaining('2024-01-01'),
      });
    });

    itCommitted('checks the columns when called without the request DTO', async () => {
      await refusedCall(
        perform('create_table', { table_name: 'r6', columns: [pk, column('cc', 'integer)')], foreign_keys: [] }),
        'Invalid data type for column "cc"'
      );
    });

    itCommitted('checks the foreign keys when called without the request DTO', async () => {
      await refusedCall(
        perform('create_table', {
          table_name: 'r7',
          columns: [pk, column('pid', 'integer')],
          foreign_keys: [foreignKey({ on_delete: 'DESTROY' })],
        }),
        /Invalid foreign key action/
      );
    });
  });

  describe('POST table/:tableName/column | add a column', () => {
    itCommitted('refuses a text default with a single quote', async () => {
      const before = await stateOf('child');
      await refused(
        send('post', url('/child/column'), { column: column('a1', 'character varying', `O'Brien`) }),
        DEFAULT_ERROR
      );
      expect(await stateOf('child')).toEqual(before);
    });

    itCommitted('refuses a foreign key column name with a quote', async () => {
      const body = { column: column('a3', 'integer'), foreign_keys: [foreignKey({ column_names: ['a"3'] })] };
      await refused(send('post', url('/child/column'), body), NAME_ERROR);
    });

    itCommitted('checks the foreign keys when called without the request DTO', async () => {
      await refusedCall(
        perform('add_column', {
          table_name: 'child',
          column: column('a4', 'integer'),
          foreign_keys: [foreignKey({ column_names: ['a4'], on_update: 'DESTROY' })],
        }),
        /Invalid foreign key action/
      );
      expect(await columnsOf('child')).not.toHaveProperty('a4');
    });
  });

  describe('PATCH table/:tableName/column | edit a column', () => {
    itCommitted('refuses a text default with a single quote', async () => {
      await refused(
        send('patch', url('/child/column'), { column: column('note', 'character varying', `O'Brien`) }),
        DEFAULT_ERROR
      );
    });

    itCommitted('checks the new column name when called without the request DTO', async () => {
      await refusedCall(
        perform('edit_column', {
          table_name: 'child',
          column: { ...column('note', 'character varying'), new_column_name: 'no"te' },
        }),
        /Invalid column name/
      );
    });
  });

  describe('PATCH table/:tableName | edit a table', () => {
    const editTable = (changes: unknown[]) => ({
      table_name: 'child',
      columns: [{ old_column: pk, new_column: pk }, ...changes],
    });

    itCommitted('refuses a new column default with a single quote', async () => {
      const changes = [{ new_column: column('e1', 'character varying', `O'Brien`) }];
      await refused(send('patch', url('/child'), editTable(changes)), DEFAULT_ERROR);
    });

    itCommitted('refuses a changed default with a single quote', async () => {
      const note = column('note', 'character varying');
      const changes = [{ old_column: note, new_column: { ...note, column_default: `O'Brien` } }];
      await refused(send('patch', url('/child'), editTable(changes)), DEFAULT_ERROR);
    });

    itCommitted('accepts a default that is left as it was', async () => {
      const note = column('note', 'character varying', `O'Brien`);
      await send('patch', url('/child'), editTable([{ old_column: note, new_column: note }])).expect(200);
    });

    itCommitted('checks the old column name when called without the request DTO', async () => {
      const changes = [{ old_column: column('no"te', 'integer'), new_column: column('note2', 'integer') }];
      await refusedCall(perform('edit_table', editTable(changes)), /Invalid column name/);
    });
  });

  describe('foreign key routes', () => {
    itCommitted('POST foreignkey refuses a column name with a quote', async () => {
      const body = { foreign_keys: [foreignKey({ column_names: ['p"d'] })] };
      await refused(send('post', url('/child/foreignkey'), body), NAME_ERROR);
    });

    itCommitted('PUT foreignkey refuses a referenced column name with a quote', async () => {
      const body = { foreign_key_id: 'any', foreign_keys: [foreignKey({ referenced_column_names: ['i"d'] })] };
      await refused(send('put', url('/linked/foreignkey'), body), NAME_ERROR);
    });

    itCommitted('PUT foreignkey keeps the old key when the new one is refused without the request DTO', async () => {
      const before = await stateOf('linked');
      const keys = async () =>
        getTooljetDbDataSource().query(
          `SELECT conname FROM pg_constraint WHERE contype = 'f' AND conrelid = $1::regclass`,
          [`"workspace_${orgId}"."${ids.linked}"`]
        );
      const [{ conname }] = await keys();
      await refusedCall(
        perform('update_foreign_key', {
          table_name: 'linked',
          foreign_key_id: conname,
          foreign_keys: [foreignKey({ on_delete: 'DESTROY' })],
        }),
        /Invalid foreign key action/
      );
      expect(await keys()).toEqual([{ conname }]);
      expect(await stateOf('linked')).toEqual(before);
    });
  });

  describe('POST resources/import | import a table', () => {
    itCommitted('refuses a column name with a quote', async () => {
      await refused(importTable('i1', [column('c"c', 'integer')]), NAME_ERROR);
    });

    itCommitted('refuses a number default that is not a single value', async () => {
      await refused(importTable('i2', [column('cc', 'integer', '1 + 1')]), DEFAULT_ERROR);
    });

    itCommitted('refuses a foreign key column name with a quote', async () => {
      const keys = [foreignKey({ column_names: ['p"d'] })];
      await refused(importTable('i3', [column('pid', 'integer')], keys), NAME_ERROR);
    });

    itCommitted('leaves nothing behind when a later table is refused', async () => {
      const idleInTransaction = async (): Promise<number> => {
        const [{ count }] = await getTooljetDbDataSource().query(
          `SELECT count(*)::int AS count FROM pg_stat_activity
           WHERE state = 'idle in transaction' AND datname IN ($1, $2)`,
          [getDefaultDataSource().options.database, getTooljetDbDataSource().options.database]
        );
        return count;
      };
      const physicalTables = async (): Promise<number> => {
        const [{ count }] = await getTooljetDbDataSource().query(
          'SELECT count(*)::int AS count FROM information_schema.tables WHERE table_schema = $1',
          [`workspace_${orgId}`]
        );
        return count;
      };
      const table = (table_name: string, extra: unknown) => ({
        id: randomUUID(),
        table_name,
        schema: { columns: [pk, extra], foreign_keys: [] },
      });
      const idleBefore = await idleInTransaction();
      const tablesBefore = await physicalTables();

      await refused(
        send('post', '/api/v2/resources/import', {
          organization_id: orgId,
          tooljet_version: '3.21.0-lts',
          app: [],
          tooljet_database: [table('both_good', column('cc', 'integer')), table('both_bad', column('c"c', 'integer'))],
        }),
        NAME_ERROR
      );

      expect(await idleInTransaction()).toBe(idleBefore);
      expect(await physicalTables()).toBe(tablesBefore);
      expect(
        await getDefaultDataSource().query(
          'SELECT table_name FROM internal_tables WHERE organization_id = $1 AND table_name IN ($2, $3)',
          [orgId, 'both_good', 'both_bad']
        )
      ).toEqual([]);
    });

    itCommitted('keeps importing column names that the create form does not allow', async () => {
      const res = await importTable(
        'i4',
        [column('Parent Id', 'integer')],
        [foreignKey({ column_names: ['Parent Id'] })]
      );
      expect(res.status).toBe(201);
    });
  });

  describe('a table holding a name with a double quote', () => {
    const tables = ['odd_column', 'odd_constraint', 'odd_index'];
    const tjdb = (sql: string) => getTooljetDbDataSource().query(sql);
    const physical = (tableName: string) => `"workspace_${orgId}"."${ids[tableName]}"`;
    const keyOf = async (tableName: string): Promise<string> => {
      const [key] = await tjdb(
        `SELECT conname FROM pg_constraint WHERE contype = 'f' AND conrelid = '${physical(tableName)}'::regclass`
      );
      return key.conname;
    };
    const refusedByName = async (pending: PromiseLike<request.Response>, tableName = 'odd_index') => {
      const before = await stateOf(tableName);
      await refused(pending, /The name ".*odd"name" in this table .*Rename it with a SQL migration/);
      expect(await stateOf(tableName)).toEqual(before);
    };

    beforeAll(async () => {
      await withRealTransactions(async () => {
        for (const name of tables) {
          await seedTable(
            name,
            [column('pid', 'integer'), column('note', 'character varying'), column('code', 'integer')],
            [foreignKey()]
          );
        }
        await tjdb(`ALTER TABLE ${physical('odd_column')} RENAME COLUMN code TO "odd""name"`);
        await tjdb(`ALTER TABLE ${physical('odd_constraint')} ADD CONSTRAINT "odd""name" CHECK (code > 0)`);
        await tjdb(`CREATE INDEX "odd""name" ON ${physical('odd_index')} (code)`);
      });
    });

    it.each(tables)('refuses to drop a column of %s', (name) =>
      withRealTransactions(() => refusedByName(send('delete', url(`/${name}/column/note`), undefined), name))
    );

    itCommitted('refuses to edit the table', () =>
      refusedByName(
        send('patch', url('/odd_index'), { table_name: 'odd_index', columns: [{ old_column: pk, new_column: pk }] })
      )
    );

    itCommitted('refuses to add a column', () =>
      refusedByName(send('post', url('/odd_index/column'), { column: column('more', 'integer') }))
    );

    itCommitted('refuses to edit a column', () =>
      refusedByName(send('patch', url('/odd_index/column'), { column: column('note', 'character varying', 'x') }))
    );

    itCommitted('refuses to create a foreign key', () =>
      refusedByName(
        send('post', url('/odd_index/foreignkey'), { foreign_keys: [foreignKey({ column_names: ['code'] })] })
      )
    );

    itCommitted('refuses to update a foreign key', async () =>
      refusedByName(
        send('put', url('/odd_index/foreignkey'), {
          foreign_key_id: await keyOf('odd_index'),
          foreign_keys: [foreignKey({ column_names: ['code'] })],
        })
      )
    );

    itCommitted('refuses to delete a foreign key', async () =>
      refusedByName(send('delete', url(`/odd_index/foreignkey/${await keyOf('odd_index')}`), undefined))
    );
  });
});
