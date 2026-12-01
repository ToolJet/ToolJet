/** @group database */
/**
 * A workspace without multi-environment that still holds pre-upgrade data above an empty development twin
 * is refused (403) rather than served an empty table. The refusal carries a machine-readable `reason` so
 * the TJDB UI can say why instead of showing a generic failure.
 */
import { ForbiddenException } from '@nestjs/common';
import {
  AUTHORING_RESOLUTION,
  TooljetDbRelationResolverService,
} from '@modules/tooljet-db/services/relation-resolver.service';

const DEVELOPMENT = { environmentId: 'env-development', priority: 1 };
const PRODUCTION = { environmentId: 'env-production', priority: 3 };

// Every query-builder call returns the builder; only the terminal read yields the rows.
const queryBuilderReturning = (rows: unknown[]) =>
  new Proxy(
    {},
    { get: (_target, method) => (method === 'getRawMany' ? async () => rows : () => queryBuilderReturning(rows)) }
  );

function buildResolver({ hasLegacyRelationAboveDevelopment }: { hasLegacyRelationAboveDevelopment: boolean }) {
  const rows = [
    { relationId: 'relation-dev', internalTableId: 'table-1', ...DEVELOPMENT },
    // Migration B's shape: the original relation (id === logical id) re-pointed upward.
    ...(hasLegacyRelationAboveDevelopment
      ? [{ relationId: 'table-1', internalTableId: 'table-1', ...PRODUCTION }]
      : [{ relationId: 'relation-prod', internalTableId: 'table-1', ...PRODUCTION }]),
  ];
  const service: any = Object.create(TooljetDbRelationResolverService.prototype);
  service.manager = { createQueryBuilder: () => queryBuilderReturning(rows), query: jest.fn().mockResolvedValue([]) };
  service.resolveEnvironment = jest.fn().mockResolvedValue(DEVELOPMENT.environmentId);
  service.resolveBranch = jest.fn().mockResolvedValue('branch-1');
  service.licenseTermsService = { getLicenseTerms: jest.fn().mockResolvedValue(false) };
  return service as TooljetDbRelationResolverService;
}

describe('TooljetDbRelationResolverService | unlicensed workspace, data above an empty development twin', () => {
  it('should refuse a write or app query, with a machine-readable reason', async () => {
    const service = buildResolver({ hasLegacyRelationAboveDevelopment: true });

    const refusal = await service.resolve('org-1', ['table-1']).catch((error) => error);

    expect(refusal).toBeInstanceOf(ForbiddenException);
    expect(refusal.getResponse()).toMatchObject({ reason: 'MULTI_ENV_LICENSE_REQUIRED' });
  });

  it('should serve the development twin to a reader and flag that the data is in a higher environment', async () => {
    const service = buildResolver({ hasLegacyRelationAboveDevelopment: true });

    await expect(service.resolveWithNotice('org-1', ['table-1'])).resolves.toEqual({
      relations: new Map([['table-1', 'relation-dev']]),
      dataAboveDevelopment: true,
    });
  });

  it('should serve a promoted table without a flag, since its development relation is its source of truth', async () => {
    const service = buildResolver({ hasLegacyRelationAboveDevelopment: false });

    await expect(service.resolveWithNotice('org-1', ['table-1'])).resolves.toEqual({
      relations: new Map([['table-1', 'relation-dev']]),
      dataAboveDevelopment: false,
    });
  });

  it('should serve the twin to dashboard authoring that opts in, and still refuse by default', async () => {
    const service = buildResolver({ hasLegacyRelationAboveDevelopment: true });

    await expect(service.resolve('org-1', ['table-1'], undefined, undefined, AUTHORING_RESOLUTION)).resolves.toEqual(
      new Map([['table-1', 'relation-dev']])
    );
    await expect(service.resolve('org-1', ['table-1'])).rejects.toBeInstanceOf(ForbiddenException);
  });
});
