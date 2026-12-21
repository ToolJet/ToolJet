/** @group working */
import { ForbiddenException } from '@nestjs/common';
import { PostgrestProxyService } from '@modules/tooljet-db/services/postgrest-proxy.service';

jest.mock('express-http-proxy', () => () => jest.fn());

describe('PostgrestProxyService.proxy | read-only resolution', () => {
  const organizationId = 'org-1';
  const environmentId = '22222222-2222-4222-8222-222222222222';
  const tableId = '11111111-1111-4111-8111-111111111111';

  function buildService() {
    const tableOperationsService = { getRemainingRowCapacity: jest.fn().mockResolvedValue(Infinity) };
    const service = new PostgrestProxyService(
      {} as any,
      { get: () => 'http://localhost:3002' } as any,
      {} as any,
      tableOperationsService as any,
      {} as any
    ) as any;
    service.signJwtPayload = jest.fn().mockReturnValue('token');
    service.replaceTableNamesAtPlaceholder = jest.fn(async (url: string) => url);
    service.validateJSONBInputs = jest.fn().mockResolvedValue({});
    service.httpProxy = jest.fn();
    service.resolveAndRewrite = jest.fn().mockResolvedValue({ url: `/${tableId}`, tableInfo: {} });
    return service;
  }

  const request = (method: string) => ({
    method,
    url: `/api/tooljet-db/proxy/${tableId}?environment_id=${environmentId}`,
    headers: { 'tj-workspace-id': organizationId },
    body: {},
  });

  it.each(['GET', 'HEAD'])('should resolve a %s request as read-only', async (method) => {
    const service = buildService();

    await service.proxy(request(method), { set: jest.fn() }, jest.fn());

    expect(service.resolveAndRewrite).toHaveBeenCalledWith(expect.any(String), organizationId, environmentId, true);
  });

  it.each(['POST', 'PATCH', 'PUT', 'DELETE'])('should not resolve a %s request as read-only', async (method) => {
    const service = buildService();

    await service.proxy(request(method), { set: jest.fn() }, jest.fn());

    expect(service.resolveAndRewrite).toHaveBeenCalledWith(expect.any(String), organizationId, environmentId, false);
  });

  describe('when the data is in a higher environment than the development twin it resolves to', () => {
    const flaggedResolution = { url: `/${tableId}`, tableInfo: {}, dataAboveDevelopment: true };

    it.each(['GET', 'POST'])('should flag a %s response and still proxy it', async (method) => {
      const service = buildService();
      service.resolveAndRewrite = jest.fn().mockResolvedValue(flaggedResolution);
      const res = { set: jest.fn() };

      await service.proxy(request(method), res, jest.fn());

      expect(res.set).toHaveBeenCalledWith('X-TJDB-Notice', 'data-in-higher-environment');
      expect(service.httpProxy).toHaveBeenCalled();
    });

    // perform() runs app queries (released apps, workflows): a lapsed workspace works on the twin like any
    // other caller, so it must not throw.
    it.each(['GET', 'POST', 'PATCH', 'DELETE'] as const)(
      'should answer a %s app query from the twin instead of refusing',
      async (method) => {
        const service = buildService();
        service.resolveAndRewrite = jest.fn().mockResolvedValue(flaggedResolution);

        const outcome = await service
          .perform(`/${tableId}`, method, { 'tj-workspace-id': organizationId }, {}, undefined)
          .catch((error: unknown) => error);

        // Past the resolver it tries a real PostgREST call, which may fail here; only the refusal is wrong.
        expect(outcome).not.toBeInstanceOf(ForbiddenException);
      }
    );

    it('should not flag an ordinary response', async () => {
      const service = buildService();
      const res = { set: jest.fn() };

      await service.proxy(request('GET'), res, jest.fn());

      expect(res.set).not.toHaveBeenCalledWith('X-TJDB-Notice', expect.anything());
    });
  });
});
