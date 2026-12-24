/** @group platform */
import { EntityManager } from 'typeorm';
import { Page } from '@entities/page.entity';

const source = Object.assign(new Page(), { id: 'source-page', name: 'Orders', handle: 'orders', index: 1 });
const savedPages: Page[] = [];

const manager = {
  findOne: async () => source,
  find: async () => [],
  query: async () => [],
  save: async (page: Page) => {
    savedPages.push(page);
    return Object.assign(page, { id: 'copied-page' });
  },
} as unknown as EntityManager;

jest.mock('../../../../src/helpers/database.helper', () => ({
  dbTransactionWrap: (callback: (manager: EntityManager) => Promise<unknown>) => callback(manager),
}));

import { PageService } from '@modules/apps/services/page.service';

describe('PageService | duplicated page auto layout', () => {
  const dependencies = [
    null,
    null,
    { findEventsForVersion: async () => [] },
    null,
    { check: async () => undefined },
    { validatePages: async () => undefined },
  ] as unknown as ConstructorParameters<typeof PageService>;
  const service = new PageService(...dependencies);

  beforeEach(() => {
    savedPages.length = 0;
    jest.spyOn(service, 'clonePageEventsAndComponents').mockResolvedValue(undefined);
    jest.spyOn(service, 'findPagesForVersion').mockResolvedValue([]);
  });

  afterEach(() => jest.restoreAllMocks());

  // Break this catches: the copy turns auto layout on and restacks a hand-placed mobile layout.
  it.each([false, true])('should keep the auto layout setting of the original page (%s)', async (autoComputeLayout) => {
    source.autoComputeLayout = autoComputeLayout;

    await service.clonePage('source-page', 'version-1', 'workspace-1');

    expect(savedPages.map((page) => page.autoComputeLayout)).toEqual([autoComputeLayout]);
  });
});
