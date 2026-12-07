/** @group platform */
import * as databaseHelper from '@helpers/database.helper';
import { CustomDomainStatusScheduler } from '@modules/custom-domains/scheduler';
import { CustomDomain } from '@entities/custom_domain.entity';
import { LIVE_DOMAIN } from '@modules/custom-domains/repository';

const manager = { find: jest.fn(), update: jest.fn() };

const activeDomain = (overrides: Partial<CustomDomain> = {}) =>
  ({
    id: 'domain-1',
    organizationId: 'ws-a',
    domain: 'apps.a.example',
    status: 'active',
    sslStatus: 'active',
    providerHostnameId: 'cf-1',
    ...overrides,
  }) as CustomDomain;

const cloudflareReply = (status: number, body?: unknown) => ({ status, json: async () => body }) as unknown as Response;

describe('CustomDomainStatusScheduler', () => {
  const cache = { invalidate: jest.fn(), rebuildOriginsSet: jest.fn(), setPendingFlag: jest.fn() };
  const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
  let scheduler: CustomDomainStatusScheduler;
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    process.env.ENABLE_CUSTOM_DOMAINS = 'true';
    scheduler = new CustomDomainStatusScheduler(logger as never, cache as never);
    fetchSpy = jest.spyOn(global, 'fetch');
    jest
      .spyOn(databaseHelper, 'dbTransactionWrap')
      .mockImplementation((operation: (m: unknown) => unknown) => operation(manager) as never);
  });

  afterEach(() => {
    jest.resetAllMocks();
    jest.restoreAllMocks();
    delete process.env.ENABLE_CUSTOM_DOMAINS;
  });

  describe('handleLiveRecheck | re-verify live domains', () => {
    const givenActiveDomains = (domains: CustomDomain[]) =>
      manager.find.mockResolvedValueOnce(domains).mockResolvedValueOnce([]);

    it('should poll only live domains', async () => {
      givenActiveDomains([]);

      await scheduler.handleLiveRecheck();

      expect(manager.find).toHaveBeenCalledWith(CustomDomain, {
        where: LIVE_DOMAIN,
        order: { id: 'ASC' },
        take: 100,
      });
    });

    it('should demote an active domain that Cloudflare reports as moved', async () => {
      givenActiveDomains([activeDomain()]);
      fetchSpy.mockResolvedValue(
        cloudflareReply(200, { success: true, result: { status: 'moved', ssl: { status: 'active' } } })
      );

      await scheduler.handleLiveRecheck();

      expect(manager.update).toHaveBeenCalledWith(
        CustomDomain,
        'domain-1',
        expect.objectContaining({ status: 'failed' })
      );
      expect(cache.invalidate).toHaveBeenCalledWith('ws-a');
      expect(cache.rebuildOriginsSet).toHaveBeenCalledTimes(1);
    });

    it('should mark an active domain deleted when Cloudflare no longer knows it', async () => {
      givenActiveDomains([activeDomain()]);
      fetchSpy
        .mockResolvedValueOnce(cloudflareReply(404))
        .mockResolvedValueOnce(cloudflareReply(200, { success: true, result: [] }));

      await scheduler.handleLiveRecheck();

      expect(manager.update).toHaveBeenCalledWith(
        CustomDomain,
        'domain-1',
        expect.objectContaining({ status: 'deleted' })
      );
      expect(cache.rebuildOriginsSet).toHaveBeenCalledTimes(1);
    });

    it('should leave a still-active domain untouched', async () => {
      givenActiveDomains([activeDomain()]);
      fetchSpy.mockResolvedValue(
        cloudflareReply(200, { success: true, result: { status: 'active', ssl: { status: 'active' } } })
      );

      await scheduler.handleLiveRecheck();

      expect(manager.update).not.toHaveBeenCalled();
      expect(cache.rebuildOriginsSet).not.toHaveBeenCalled();
    });

    it('should keep a domain trusted when Cloudflare cannot be asked', async () => {
      givenActiveDomains([activeDomain()]);
      fetchSpy.mockResolvedValue(cloudflareReply(500, { success: false, errors: [{ message: 'down' }] }));

      await scheduler.handleLiveRecheck();

      expect(manager.update).not.toHaveBeenCalled();
    });

    it('should do nothing when custom domains are disabled', async () => {
      process.env.ENABLE_CUSTOM_DOMAINS = 'false';

      await scheduler.handleLiveRecheck();

      expect(manager.find).not.toHaveBeenCalled();
    });
  });
});
