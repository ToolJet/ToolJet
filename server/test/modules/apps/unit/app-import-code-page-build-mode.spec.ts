/** @group platform */
import { AppImportExportService } from '@modules/apps/services/app-import-export.service';
import { App } from 'src/entities/app.entity';
import { EntityManager } from 'typeorm';

const APP_ID = 'app-1';

type Root = { id: string; type: string; properties: string | null };

/**
 * The imported app as the method's reads see it: its build mode, its root pack and library components, and every
 * component that is not one of the code pages it keeps.
 */
const managerWith = ({
  buildMode = 'visual',
  roots = [],
  others = [],
}: {
  buildMode?: string;
  roots?: Root[];
  others?: string[];
}) => ({
  query: jest.fn(async (sql: string) => {
    if (sql.includes('SELECT build_mode')) return [{ build_mode: buildMode }];
    if (sql.includes('<> ALL')) return others.map((id) => ({ id }));
    if (sql.startsWith('DELETE')) return [];
    return roots;
  }),
  update: jest.fn(),
});

const warn = jest.fn();

// The method reads only the transaction logger from the service, so it runs on the prototype with that alone.
const settleImportedBuildMode = (manager: ReturnType<typeof managerWith>) =>
  (
    AppImportExportService.prototype as unknown as {
      settleImportedBuildMode: (m: EntityManager, appId: string) => Promise<void>;
    }
  ).settleImportedBuildMode.call({ transactionLogger: { warn } }, manager as unknown as EntityManager, APP_ID);

const codePage = (flag: unknown = '{{true}}', id = 'c-1'): Root => ({
  id,
  type: 'LibraryComponent',
  properties: JSON.stringify({ codePage: { value: flag } }),
});

const deletes = (manager: ReturnType<typeof managerWith>) =>
  manager.query.mock.calls.filter(([sql]) => String(sql).startsWith('DELETE'));

describe('AppImportExportService', () => {
  afterEach(() => jest.clearAllMocks());

  describe('settleImportedBuildMode | an imported app with a code page', () => {
    it.each([true, 'true', '{{true}}'])('should switch the app to Code mode for codePage %p', async (flag) => {
      const manager = managerWith({ roots: [codePage(flag)] });
      await settleImportedBuildMode(manager);
      expect(manager.update).toHaveBeenCalledWith(App, { id: APP_ID }, { buildMode: 'code' });
      expect(deletes(manager)).toEqual([]);
    });

    it('should read a component that holds a NUL in unrelated code', async () => {
      const properties = JSON.stringify({ code: { value: 'a\u0000b' }, codePage: { value: '{{true}}' } });
      const manager = managerWith({ roots: [{ id: 'c-1', type: 'PackComponent', properties }] });
      await settleImportedBuildMode(manager);
      expect(manager.update).toHaveBeenCalled();
    });

    it('should keep a Code mode app that holds only its code pages as it is', async () => {
      const manager = managerWith({ buildMode: 'code', roots: [codePage(), codePage('{{true}}', 'c-2')] });
      await settleImportedBuildMode(manager);
      expect(manager.update).not.toHaveBeenCalled();
      expect(deletes(manager)).toEqual([]);
    });
  });

  describe('settleImportedBuildMode | an app that mixes code with visual components (made before they were kept apart)', () => {
    it('should keep the code pages, drop the visual components and their events, and switch to Code mode', async () => {
      const manager = managerWith({ roots: [codePage()], others: ['text-1', 'child-of-code-page'] });
      await settleImportedBuildMode(manager);

      expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('<> ALL'), [APP_ID, ['c-1'], null]);
      expect(deletes(manager)).toEqual([
        [expect.stringContaining('FROM event_handlers'), [['text-1', 'child-of-code-page']]],
        [expect.stringContaining('FROM components'), [['text-1', 'child-of-code-page']]],
      ]);
      expect(manager.update).toHaveBeenCalledWith(App, { id: APP_ID }, { buildMode: 'code' });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('2 visual component(s)'));
    });

    it('should drop a library component that is not a code page from a Code mode app', async () => {
      const manager = managerWith({
        buildMode: 'code',
        roots: [codePage(), codePage('{{false}}', 'c-2')],
        others: ['c-2'],
      });
      await settleImportedBuildMode(manager);
      expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('<> ALL'), [APP_ID, ['c-1'], null]);
      expect(deletes(manager)).toEqual([
        [expect.stringContaining('FROM event_handlers'), [['c-2']]],
        [expect.stringContaining('FROM components'), [['c-2']]],
      ]);
      expect(manager.update).not.toHaveBeenCalled();
    });

    it('should drop every visual component of a Code mode app with no code page', async () => {
      const manager = managerWith({ buildMode: 'code', others: ['text-1'] });
      await settleImportedBuildMode(manager);
      expect(manager.query).toHaveBeenCalledWith(expect.stringContaining('<> ALL'), [APP_ID, [], null]);
      expect(deletes(manager)).toHaveLength(2);
    });
  });

  describe('settleImportedBuildMode | a visual app', () => {
    it('should leave an app without a code page as it is, whatever else it holds', async () => {
      const manager = managerWith({
        roots: [
          codePage('{{false}}'),
          { id: 'c-2', type: 'PackComponent', properties: null },
          { id: 'c-3', type: 'LibraryComponent', properties: 'not json' },
        ],
        others: ['text-1'],
      });
      await settleImportedBuildMode(manager);
      expect(manager.update).not.toHaveBeenCalled();
      expect(manager.query).not.toHaveBeenCalledWith(expect.stringContaining('<> ALL'), expect.anything());
      expect(deletes(manager)).toEqual([]);
    });
  });
});
