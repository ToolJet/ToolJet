/**
 * PUT /v2/apps/:id/versions/:versionId/pages writes only the editable page keys. Every key the
 * editor sends (pageMenuSlice, componentsSlice, variablesSlice) keeps saving.
 *
 * Strategy (repo precedent: page-service-lookup-scope.spec.ts): mock dbTransactionWrap and
 * drive the manager per test.
 */

import { BadRequestException } from '@nestjs/common';
import { Page } from '@entities/page.entity';
import { PageService } from '@modules/apps/services/page.service';
import { UpdatePageDto } from '@modules/apps/dto/page';

const managerUpdate = jest.fn();
const findOne = jest.fn();
const query = jest.fn();

jest.mock('../../../../src/helpers/database.helper', () => ({
  dbTransactionWrap: jest.fn().mockImplementation(async (cb: (manager: unknown) => Promise<unknown>) => {
    return cb({ findOne, update: managerUpdate, query });
  }),
}));

type Ctor = ConstructorParameters<typeof PageService>;

/** @group platform */
describe('PageService', () => {
  const appValidationService = { check: jest.fn().mockResolvedValue({ errors: [], warnings: [] }) };
  const service = new PageService(
    null as unknown as Ctor[0],
    null as unknown as Ctor[1],
    null as unknown as Ctor[2],
    null as unknown as Ctor[3],
    appValidationService as unknown as Ctor[4],
    null as unknown as Ctor[5]
  );

  const update = (diff: Record<string, unknown>) =>
    service.updatePage({ pageId: 'p1', diff } as unknown as UpdatePageDto, 'v1');

  beforeEach(() => {
    jest.clearAllMocks();
    findOne.mockResolvedValue({ id: 'p1', appVersionId: 'v1', type: 'default', name: 'Home', handle: 'home' });
    managerUpdate.mockResolvedValue({ affected: 1 });
  });

  describe('updatePage | Writable page keys', () => {
    it.each([
      ['appVersionId', 'other-version'],
      ['id', 'other-page'],
      ['appId', 'other-app'],
      ['co_relation_id', 'other-identity'],
      ['createdAt', '2020-01-01'],
      ['appVersion', { id: 'other-version' }],
      ['components', []],
    ])('should reject a diff that sets %s, and write nothing', async (key, value) => {
      await expect(update({ [key]: value })).rejects.toBeInstanceOf(BadRequestException);

      expect(managerUpdate).not.toHaveBeenCalled();
      expect(findOne).not.toHaveBeenCalled();
    });

    it.each([
      ['name', 'Renamed'],
      ['handle', 'renamed'],
      ['hidden', { value: '{{true}}', fxActive: true }],
      ['disabled', true],
      ['icon', 'IconHome'],
      ['url', 'https://example.com'],
      ['openIn', 'new_tab'],
      ['type', 'url'],
      ['targetCorelationId', '6f1c9a52-6a43-4c39-9a10-2b9f3d0e3c11'],
      ['groupByFolder', true],
      ['pageHeader', { enabled: true }],
      ['pageFooter', { enabled: false }],
      ['autoComputeLayout', false],
      ['variables', {}],
    ])('should save an editor update of %s', async (key, value) => {
      await update({ [key]: value });

      expect(managerUpdate).toHaveBeenCalledWith(Page, 'p1', { [key]: value });
    });
  });
});
