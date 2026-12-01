/** @group database */
/**
 * Dashboard authoring resolves a table with `AUTHORING_RESOLUTION`, so a workspace without multi-environment can
 * still edit a table whose data sits in a higher environment (its development twin). Resolving without the option
 * keeps the resolver's refusal, which is what app queries rely on.
 */
import { TooljetDbTableOperationsService } from '@modules/tooljet-db/services/tooljet-db-table-operations.service';
import { AUTHORING_RESOLUTION } from '@modules/tooljet-db/services/relation-resolver.service';

function buildService() {
  const relation = { id: 'relation-dev' };
  const service: any = Object.create(TooljetDbTableOperationsService.prototype);
  service.manager = { findOne: jest.fn().mockResolvedValue({ id: 'table-1', tableName: 'orders' }) };
  service.relationResolverService = { getRelation: jest.fn().mockResolvedValue(relation) };
  return service as TooljetDbTableOperationsService & { relationResolverService: { getRelation: jest.Mock } };
}

describe('TooljetDbTableOperationsService.resolveTable | authoring resolution', () => {
  it('should pass the authoring option through to the resolver', async () => {
    const service = buildService();

    await service.resolveTable('org-1', 'orders', undefined, undefined, AUTHORING_RESOLUTION);

    expect(service.relationResolverService.getRelation).toHaveBeenCalledWith(
      'org-1',
      'table-1',
      undefined,
      undefined,
      AUTHORING_RESOLUTION
    );
  });

  it('should resolve without the option by default, so app queries keep the refusal', async () => {
    const service = buildService();

    await service.resolveTable('org-1', 'orders', undefined);

    expect(service.relationResolverService.getRelation).toHaveBeenCalledWith(
      'org-1',
      'table-1',
      undefined,
      undefined,
      {}
    );
  });
});
