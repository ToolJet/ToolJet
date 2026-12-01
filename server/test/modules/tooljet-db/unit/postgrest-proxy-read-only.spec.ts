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

    // perform() runs app queries (released apps, workflows): an empty 200 there reads as data loss, and a
    // write would land in the twin.
    it.each(['GET', 'POST', 'PATCH', 'DELETE'] as const)(
      'should refuse a %s app query instead of answering from the twin',
      async (method) => {
        const service = buildService();
        service.resolveAndRewrite = jest.fn().mockResolvedValue(flaggedResolution);

        const refusal = await service
          .perform(`/${tableId}`, method, { 'tj-workspace-id': organizationId }, {}, undefined)
          .catch((error: unknown) => error);

        expect(refusal).toBeInstanceOf(ForbiddenException);
        expect((refusal as ForbiddenException).getResponse()).toMatchObject({ reason: 'MULTI_ENV_LICENSE_REQUIRED' });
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
