/** @group database */
/**
 * A workspace without multi-environment that still holds pre-upgrade data above an empty development twin
 * works on the twin, whoever the caller is: like data sources, a lapsed workspace has one environment. The
 * situation is still reported (`dataAboveDevelopment`) so the dashboard proxy can say where the data is.
 */
import { TooljetDbRelationResolverService } from '@modules/tooljet-db/services/relation-resolver.service';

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
  it('should serve the development twin to every caller, with no option needed', async () => {
    const service = buildResolver({ hasLegacyRelationAboveDevelopment: true });

    await expect(service.resolve('org-1', ['table-1'])).resolves.toEqual(new Map([['table-1', 'relation-dev']]));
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
});
