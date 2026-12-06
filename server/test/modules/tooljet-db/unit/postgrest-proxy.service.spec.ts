/** @group working */
import { HttpException } from '@nestjs/common';
import { PostgrestProxyService } from '@modules/tooljet-db/services/postgrest-proxy.service';
import { TooljetDatabaseError } from '@modules/tooljet-db/types';
import { proxiedTableRef } from '@modules/tooljet-db/helpers/postgrest-url-refs';

type ProxyOptions = { userResDecorator: (...args: unknown[]) => unknown };
let options: ProxyOptions;
jest.mock('express-http-proxy', () => (_url: string, config: ProxyOptions) => {
  options = config;
  return jest.fn();
});

const config = { get: () => 'http://localhost:3002' };

describe('PostgREST proxy', () => {
  describe('schema cache rejection', () => {
    it('returns a retryable explicit rejection instead of hanging when PostgREST returns an empty error', () => {
      new PostgrestProxyService({} as never, config as never, {} as never, {} as never, {} as never);
      try {
        options.userResDecorator(
          { statusCode: 404 },
          Buffer.from('{}'),
          { headers: { tableInfo: { garden: 'garden' } } },
          {}
        );
        throw new Error('Expected rejection');
      } catch (error) {
        expect(error).toBeInstanceOf(TooljetDatabaseError);
        expect(error.toString()).toContain('schema cache');
      }
    });
  });

  describe('request body', () => {
    const service = (columns: Array<{ column_name: string; data_type: string }>) => {
      const tableOperations = {
        perform: jest.fn().mockResolvedValue({ columns }),
      };
      const proxy = new PostgrestProxyService(
        {} as never,
        config as never,
        {} as never,
        tableOperations as never,
        {} as never
      );
      return { proxy, tableOperations };
    };

    it('keeps a list of rows a list when the table has no JSONB columns', async () => {
      const { proxy } = service([{ column_name: 'name', data_type: 'text' }]);
      const rows = [{ name: 'a' }, { name: 'b' }];
      expect(await proxy['validateJSONBInputs']('org', 'garden', rows, undefined)).toEqual(rows);
    });

    it('parses JSONB values row by row and reads the table once', async () => {
      const { proxy, tableOperations } = service([{ column_name: 'meta', data_type: 'jsonb' }]);
      const rows = [
        { name: 'a', meta: '{"x":1}' },
        { name: 'b', meta: { y: 2 } },
      ];
      expect(await proxy['validateJSONBInputs']('org', 'garden', rows, undefined)).toEqual([
        { name: 'a', meta: { x: 1 } },
        { name: 'b', meta: { y: 2 } },
      ]);
      expect(tableOperations.perform).toHaveBeenCalledTimes(1);
    });

    it('rejects a list with an invalid JSONB value in any row', async () => {
      const { proxy } = service([{ column_name: 'meta', data_type: 'jsonb' }]);
      await expect(
        proxy['validateJSONBInputs']('org', 'garden', [{ meta: { ok: true } }, { meta: 'not json' }], undefined)
      ).rejects.toBeInstanceOf(HttpException);
    });

    it('leaves a single row as it was', async () => {
      const { proxy } = service([{ column_name: 'meta', data_type: 'jsonb' }]);
      expect(await proxy['validateJSONBInputs']('org', 'garden', { name: 'a', meta: '{"x":1}' }, undefined)).toEqual({
        name: 'a',
        meta: { x: 1 },
      });
      const plain = service([{ column_name: 'name', data_type: 'text' }]);
      expect(await plain.proxy['validateJSONBInputs']('org', 'garden', { name: 'a' }, undefined)).toEqual({
        name: 'a',
      });
    });

    const proxyFor = (remainingRowCapacity: number) => {
      const tableOperations = {
        perform: jest.fn().mockResolvedValue({ columns: [{ column_name: 'name', data_type: 'text' }] }),
        getRemainingRowCapacity: jest.fn().mockResolvedValue(remainingRowCapacity),
      };
      const proxy = new PostgrestProxyService(
        {} as never,
        config as never,
        {} as never,
        tableOperations as never,
        {} as never
      );
      proxy['signJwtPayload'] = () => 'token';
      proxy['resolveAndRewrite'] = async (url: string) => ({
        url,
        tableInfo: { [tableId]: 'garden' },
        dataAboveDevelopment: false,
      });
      const httpProxy = jest.fn();
      proxy['httpProxy'] = httpProxy;
      return { proxy, httpProxy };
    };
    const tableId = '11111111-1111-4111-8111-111111111111';
    const postRequest = (body: unknown) => ({
      method: 'POST',
      url: `/api/tooljet-db/proxy/${tableId}`,
      headers: { 'tj-workspace-id': 'org' },
      body,
    });

    it('forwards a bulk insert to PostgREST as a list of rows', async () => {
      const { proxy, httpProxy } = proxyFor(500);
      const rows = [{ name: 'a' }, { name: 'b' }];
      const req = postRequest(rows);
      await proxy.proxy(req, { set: jest.fn() }, jest.fn());
      expect(req.body).toEqual(rows);
      expect(httpProxy).toHaveBeenCalled();
    });

    it('allows a bulk insert that uses exactly the rows the Workspace has left', async () => {
      const { proxy, httpProxy } = proxyFor(2);
      await proxy.proxy(postRequest([{ name: 'a' }, { name: 'b' }]), { set: jest.fn() }, jest.fn());
      expect(httpProxy).toHaveBeenCalled();
    });

    it('rejects a bulk insert with more rows than the Workspace has left', async () => {
      const { proxy, httpProxy } = proxyFor(1);
      await expect(
        proxy.proxy(postRequest([{ name: 'a' }, { name: 'b' }]), { set: jest.fn() }, jest.fn())
      ).rejects.toMatchObject({ status: 451 });
      expect(httpProxy).not.toHaveBeenCalled();
    });

    describe('table the guard checked', () => {
      const otherTableId = '77777777-7777-4777-8777-777777777777';
      const patchRequest = (url: string, checkedTableId: string | undefined) => ({
        method: 'PATCH',
        url,
        headers: { 'tj-workspace-id': 'org' },
        body: { name: 'a' },
        tj_resource_id: checkedTableId,
      });

      it('forwards a row change to the table the guard checked', async () => {
        const { proxy, httpProxy } = proxyFor(500);
        await proxy.proxy(
          patchRequest(`/api/tooljet-db/proxy/${tableId}?id=eq.1`, tableId),
          { set: jest.fn() },
          jest.fn()
        );
        expect(httpProxy).toHaveBeenCalled();
      });

      it('refuses a row change to another table than the guard checked', async () => {
        const { proxy, httpProxy } = proxyFor(500);
        await expect(
          proxy.proxy(
            patchRequest(`/api/tooljet-db/proxy/${otherTableId}?id=eq.1`, tableId),
            { set: jest.fn() },
            jest.fn()
          )
        ).rejects.toMatchObject({ status: 403 });
        expect(httpProxy).not.toHaveBeenCalled();
      });

      it('forwards a row change when the guard checked no single table', async () => {
        const { proxy, httpProxy } = proxyFor(500);
        await proxy.proxy(
          patchRequest(`/api/tooljet-db/proxy/${tableId}?id=eq.1`, undefined),
          { set: jest.fn() },
          jest.fn()
        );
        expect(httpProxy).toHaveBeenCalled();
      });
    });
  });
});

const TABLE = '11111111-1111-4111-8111-111111111111';
const OTHER = '77777777-7777-4777-8777-777777777777';

describe('proxiedTableRef | the table a /proxy request changes, read the way the proxy reads it', () => {
  it('should return the table of the proxy path', () => {
    expect(proxiedTableRef(`/api/tooljet-db/proxy/${TABLE}`)).toEqual({ id: TABLE });
  });

  it('should ignore the query string, embedded tables included', () => {
    expect(proxiedTableRef(`/api/tooljet-db/proxy/${TABLE}?select=*,${OTHER}(name)&id=eq.1`)).toEqual({ id: TABLE });
  });

  it('should return the first table when an encoded "?" hides a second proxy path in a placeholder URL', () => {
    const url = `/api/tooljet-db/proxy/${OTHER}%3Fname=neq.%24%7Bx%7D/proxy/${TABLE}`;
    expect(proxiedTableRef(url)).toEqual({ id: OTHER });
  });

  it('should keep an encoded "?" as part of the path when the URL has no placeholder', () => {
    expect(proxiedTableRef(`/api/tooljet-db/proxy/${OTHER}%3Fname=eq.a/proxy/${TABLE}`)).toBeUndefined();
  });

  it.each([
    ['encoded', `/api/tooljet-db/proxy/%24%7Bstudents%7D?id=eq.1`],
    ['plain', '/api/tooljet-db/proxy/${students}?id=eq.1'],
  ])('should return the table name of a %s ${name} path', (_kind, url) => {
    expect(proxiedTableRef(url)).toEqual({ name: 'students' });
  });

  it('should return nothing for a URL that cannot be decoded', () => {
    expect(proxiedTableRef(`/api/tooljet-db/proxy/${TABLE}?name=eq.%E0%A4%A`)).toBeUndefined();
  });

  it('should return nothing for a path that does not name one table', () => {
    expect(proxiedTableRef('/api/tooljet-db/proxy/')).toBeUndefined();
    expect(proxiedTableRef('/api/tooljet-db/proxy/not-a-table')).toBeUndefined();
    expect(proxiedTableRef(`/api/tooljet-db/proxy/${TABLE}/extra`)).toBeUndefined();
  });
});
