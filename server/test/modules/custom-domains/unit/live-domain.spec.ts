import { CustomDomainRepository } from '@modules/custom-domains/repository';
import { CustomDomainStatusScheduler } from '@modules/custom-domains/scheduler';
import { fetchAppWorkspaceDomainOrigins } from '@helpers/bootstrap.helper';
import * as databaseHelper from '@helpers/database.helper';
import { DataSource, EntityManager, In, IsNull, Not } from 'typeorm';
import { TransactionLogger } from '@modules/logging/service';
import { CustomDomainCacheService } from '@modules/custom-domains/cache.service';

const manager = {
  find: jest.fn(),
  update: jest.fn(),
  remove: jest.fn(),
};

const LIVE = { status: 'active', sslStatus: 'active' };

/** @group platform */
describe('custom domain is only live once its certificate is active', () => {
  const repository = new CustomDomainRepository({ createEntityManager: () => ({}) } as unknown as DataSource);

  beforeEach(() => jest.resetAllMocks());

  describe('repository', () => {
    test('the active domain of a workspace requires an active certificate', async () => {
      const findOne = jest.spyOn(repository, 'findOne').mockResolvedValue(null);
      await repository.findActiveByOrganizationId('workspace-1');
      expect(findOne).toHaveBeenCalledWith({ where: { organizationId: 'workspace-1', ...LIVE } });
    });

    test('resolving a hostname to its workspace requires an active certificate', async () => {
      const findOne = jest.spyOn(repository, 'findOne').mockResolvedValue(null);
      await repository.findActiveDomain('Tools.Example.com');
      expect(findOne).toHaveBeenCalledWith({
        where: { domain: 'tools.example.com', ...LIVE },
        relations: ['organization'],
      });
    });
  });

  describe('frame ancestors for an app', () => {
    test('trust only a workspace domain whose certificate is active', async () => {
      const query = jest.fn().mockResolvedValue([]);
      await fetchAppWorkspaceDomainOrigins(
        { query } as unknown as DataSource,
        '0b6f6c0e-8f39-4a43-9a4f-6d1c4e2a7b10',
        console
      );
      expect(query.mock.calls[0][0]).toMatch(/cd\.ssl_status = 'active'/);
    });
  });

  describe('status scheduler', () => {
    const cache = {
      hasPendingDomains: jest.fn(),
      clearPendingFlag: jest.fn(),
      invalidate: jest.fn(),
      rebuildOriginsSet: jest.fn(),
    };
    const logger = { log: jest.fn(), warn: jest.fn(), error: jest.fn() };
    const scheduler = new CustomDomainStatusScheduler(
      logger as unknown as TransactionLogger,
      cache as unknown as CustomDomainCacheService
    );
    const awaitingCertificate = {
      id: 'domain-1',
      organizationId: 'workspace-1',
      domain: 'tools.example.com',
      providerHostnameId: 'hostname-1',
      status: 'active',
      sslStatus: 'pending',
    };

    beforeEach(() => {
      process.env.ENABLE_CUSTOM_DOMAINS = 'true';
      cache.hasPendingDomains.mockResolvedValue(true);
      jest
        .spyOn(databaseHelper, 'dbTransactionWrap')
        .mockImplementation((operation) => operation(manager as unknown as EntityManager));
    });

    afterEach(() => {
      delete process.env.ENABLE_CUSTOM_DOMAINS;
    });

    test('keeps polling a verified hostname whose certificate is still pending', async () => {
      manager.find.mockResolvedValue([]);
      await scheduler.handleCron();

      expect(manager.find.mock.calls[0][1]).toEqual({
        where: [
          { status: In(['pending_verification', 'pending_ssl']) },
          { status: 'active', sslStatus: Not('active') },
          { status: 'active', sslStatus: IsNull() },
        ],
        take: 50,
      });
    });

    test('turns the domain live and refreshes caches once the certificate is issued', async () => {
      manager.find.mockResolvedValue([awaitingCertificate]);
      global.fetch = jest.fn().mockResolvedValue({
        status: 200,
        json: async () => ({ success: true, result: { status: 'active', ssl: { status: 'active' } } }),
      }) as unknown as typeof fetch;

      await scheduler.handleCron();

      expect(manager.update).toHaveBeenCalledWith(expect.anything(), 'domain-1', {
        status: 'active',
        sslStatus: 'active',
        verificationErrors: null,
      });
      expect(cache.invalidate).toHaveBeenCalledWith('workspace-1');
      expect(cache.rebuildOriginsSet).toHaveBeenCalled();
    });
  });
});
