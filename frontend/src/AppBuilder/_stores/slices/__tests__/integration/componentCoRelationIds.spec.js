/**
 * A component's co_relation_id is its identity across versions; comment pins anchor on it. The server mints it when
 * a component is created and returns it, and the editor keeps it. A copy (paste, duplicate) never keeps its source's.
 *
 * Everything runs against the REAL composed store; only HTTP is controlled.
 */
import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import * as Y from 'yjs';
import { server } from '@/test/msw/server';
import useStore from '@/AppBuilder/_stores/store';
import { seedApp } from '@/test/app-builder';
import { buttonConfig } from '@tooljet/widget-definitions';

const state = () => useStore.getState();
const BUTTON_ID = '3f1c2b7a-5d4e-4c8b-9a1f-2e6d7c8b9a01';
const coRelationIdOf = (id) => state().getCurrentPageComponents()[id]?.component?.co_relation_id;

/** A button as a drop produces it; `co_relation_id` stands for what a copied definition carries over. */
const button = (id, co_relation_id) => ({
  id,
  name: `button${id.slice(0, 4)}`,
  component: {
    component: 'Button',
    name: buttonConfig.name,
    displayName: buttonConfig.displayName,
    definition: JSON.parse(JSON.stringify(buttonConfig.definition)),
    parent: null,
    ...(co_relation_id ? { co_relation_id } : {}),
  },
  layouts: { desktop: { top: 0, left: 0, width: 8, height: 40 } },
});

const createReturns = (coRelationIds, status = 201) =>
  server.use(
    http.post('*/v2/apps/:appId/versions/:versionId/components', () =>
      HttpResponse.json(status < 300 ? { coRelationIds } : { message: 'failed' }, { status })
    )
  );

beforeEach(() => {
  seedApp({});
  state().setApp({ appId: 'app-1' }, 'canvas');
  state().setCurrentVersionId('version-1');
});

describe('component co_relation_id in the editor', () => {
  test('a component added to the canvas keeps the co_relation_id the server minted', async () => {
    createReturns({ [BUTTON_ID]: 'corel-new' });

    await state().addComponentToCurrentPage([button(BUTTON_ID)], 'canvas');

    expect(coRelationIdOf(BUTTON_ID)).toBe('corel-new');
  });

  test('a copy never keeps the co_relation_id of the component it was copied from', async () => {
    createReturns(null, 500);

    await state().addComponentToCurrentPage([button(BUTTON_ID, 'corel-of-source')], 'canvas');

    expect(coRelationIdOf(BUTTON_ID)).toBeUndefined();
  });

  test('a pasted component keeps the co_relation_id the batch save minted', async () => {
    server.use(
      http.put('*/v2/apps/:appId/versions/:versionId/components/batch', () =>
        HttpResponse.json({ created: 1, coRelationIds: { [BUTTON_ID]: 'corel-paste' } })
      )
    );

    await state().pasteComponents([button(BUTTON_ID, 'corel-of-source')], 'canvas');

    expect(coRelationIdOf(BUTTON_ID)).toBe('corel-paste');
  });

  test('other editors are told the co_relation_ids the server minted', async () => {
    const ymap = new Y.Doc().getMap('updates');
    state().multiplayer.setYMap(ymap);
    createReturns({ [BUTTON_ID]: 'corel-new' });

    await state().addComponentToCurrentPage([button(BUTTON_ID)], 'canvas');

    expect(ymap.get('updates')).toMatchObject({
      type: 'components',
      operation: 'co_relation_ids',
      diff: { [BUTTON_ID]: 'corel-new' },
    });
  });

  test("a colleague's co_relation_ids reach this editor's components", () => {
    seedApp({ [BUTTON_ID]: button(BUTTON_ID) });
    state().setCurrentVersionId('version-1');
    state().setSelectedVersion?.({ id: 'version-1' });

    state().multiplayer.processUpdate({
      type: 'components',
      operation: 'co_relation_ids',
      diff: { [BUTTON_ID]: 'corel-from-colleague' },
      pageId: state().getCurrentPageId('canvas'),
      versionId: state().selectedVersion?.id,
    });

    expect(coRelationIdOf(BUTTON_ID)).toBe('corel-from-colleague');
  });
});
