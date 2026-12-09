import { Injectable } from '@nestjs/common';
import { DataSource, FindOptionsWhere, In, IsNull, Not, Repository } from 'typeorm';
import { CustomDomain } from '@entities/custom_domain.entity';

/**
 * A domain is live only when Cloudflare has verified the hostname AND issued its certificate.
 * `status` alone means "CNAME found": routing users there before the certificate exists fails TLS.
 */
export const LIVE_DOMAIN: FindOptionsWhere<CustomDomain> = { status: 'active', sslStatus: 'active' };

/** Domains the status scheduler still has to poll: unverified hostnames, and verified ones awaiting a certificate. */
export const AWAITING_PROVIDER: FindOptionsWhere<CustomDomain>[] = [
  { status: In(['pending_verification', 'pending_ssl']) },
  { status: 'active', sslStatus: Not('active') },
  { status: 'active', sslStatus: IsNull() },
];

@Injectable()
export class CustomDomainRepository extends Repository<CustomDomain> {
  constructor(private readonly dataSource: DataSource) {
    super(CustomDomain, dataSource.createEntityManager());
  }

  async findByOrganizationId(organizationId: string): Promise<CustomDomain | null> {
    return this.findOne({ where: { organizationId } });
  }

  async findActiveByOrganizationId(organizationId: string): Promise<CustomDomain | null> {
    return this.findOne({ where: { organizationId, ...LIVE_DOMAIN } });
  }

  async findByDomain(domain: string): Promise<CustomDomain | null> {
    return this.findOne({ where: { domain: domain.toLowerCase() } });
  }

  async findActiveDomain(domain: string): Promise<CustomDomain | null> {
    return this.findOne({
      where: { domain: domain.toLowerCase(), ...LIVE_DOMAIN },
      relations: ['organization'],
    });
  }

  async findPendingDomains(limit: number): Promise<CustomDomain[]> {
    return this.find({ where: AWAITING_PROVIDER, take: limit });
  }

  async findStalePendingDomains(cutoffDate: Date, limit: number): Promise<CustomDomain[]> {
    return this.createQueryBuilder('cd')
      .where('cd.status IN (:...statuses)', { statuses: ['pending_verification', 'pending_ssl'] })
      .andWhere('cd.updated_at < :cutoff', { cutoff: cutoffDate })
      .take(limit)
      .getMany();
  }
}
