/** @group platform */
import { EntityManager } from 'typeorm';
import { AppVersion } from '@entities/app_version.entity';
import { Page } from '@entities/page.entity';
import { VersionsCreateService } from '@modules/versions/services/create.service';

class CopyService extends VersionsCreateService {
  constructor() {
    super(...([null, null, null, null, null] as unknown as ConstructorParameters<typeof VersionsCreateService>));
  }
  copyPages(manager: EntityManager, version: AppVersion) {
    return this.createNewPagesAndComponentsForVersion(manager, version, 'source-version', 'source-page', {});
  }
}

async function copiedPages(autoComputeLayout: boolean) {
  const source = Object.assign(new Page(), { id: 'source-page', name: 'Home', components: [], autoComputeLayout });
  const saved: Page[] = [];
  const builder = { leftJoinAndSelect: () => builder, where: () => builder, getMany: async () => [source] };
  const manager = {
    createQueryBuilder: () => builder,
    find: async () => [],
    create: (_entity: unknown, values: Partial<Page>) => Object.assign(new Page(), values),
    save: async (rows: Page | unknown[]) => {
      if (rows instanceof Page) saved.push(Object.assign(rows, { id: 'copied-page' }));
      return rows;
    },
    update: async () => undefined,
  } as unknown as EntityManager;

  await new CopyService().copyPages(manager, Object.assign(new AppVersion(), { id: 'new-version' }));
  return saved;
}

describe('VersionsCreateService | copied page auto layout', () => {
  // Break this catches: the new version drops the setting, so the database default turns auto layout off.
  it.each([true, false])('should keep the auto layout setting of the source version page (%s)', async (setting) => {
    expect((await copiedPages(setting)).map((page) => page.autoComputeLayout)).toEqual([setting]);
  });
});
