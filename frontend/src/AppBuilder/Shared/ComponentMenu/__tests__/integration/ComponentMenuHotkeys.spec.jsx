import React, { useState } from 'react';
import { screen } from '@testing-library/react';
import _useStore from '@/AppBuilder/_stores/store';
import { AppBuilderTestSession, componentDefinition, seedApp } from '@/test/app-builder';
import { HotkeyProvider } from '@/AppBuilder/AppCanvas/HotkeyProvider';
import { Inspector } from '@/AppBuilder/RightSideBar/Inspector/Inspector';
import ComponentMenu from '../../ComponentMenu';
import ComponentMenuOverlay from '../../ComponentMenuOverlay';

function EditorMenus({ entryPoint, target }) {
  const [open, setOpen] = useState(true);
  return (
    <HotkeyProvider mode="edit" currentLayout="desktop" canvasMaxWidth={1292}>
      <div className="real-canvas">
        <button id="c1">Canvas component</button>
      </div>
      {entryPoint === 'canvas' ? (
        open && (
          <ComponentMenuOverlay position={{ x: 100, y: 100 }} onClose={() => setOpen(false)} darkMode={false}>
            <ComponentMenu target={target} onClose={() => setOpen(false)} />
          </ComponentMenuOverlay>
        )
      ) : (
        <Inspector
          selectedComponentId="c1"
          darkMode={false}
          pages={[]}
          componentDefinitionChanged={() => {}}
          handleRightSidebarToggle={() => {}}
        />
      )}
    </HotkeyProvider>
  );
}

const prepare = async () => {
  const session = new AppBuilderTestSession({
    scenario: {
      surface: 'app-editor',
      capabilities: {
        observers: true,
        media: { matches: false },
        network: [{ method: 'put', url: '*/v2/apps/*/versions/*/components/batch', json: {} }],
      },
    },
  });
  seedApp({
    c1: {
      ...componentDefinition('c1', 'text1', 'Text', { text: { value: 'Hello' } }),
      layouts: { desktop: { left: 4, top: 20, width: 8, height: 40 } },
    },
  });
  await session.store.act('setSelectedComponents', ['c1']);
  await session.store.act('resetUndoRedoStack');
  return session;
};

const openMenu = async (session, entryPoint) => {
  const target = session.store.read((state) => ({
    componentId: 'c1',
    moduleId: 'canvas',
    pageId: state.getCurrentPageId(),
    versionId: state.currentVersionId,
  }));
  session.render(<EditorMenus entryPoint={entryPoint} target={target} />);
  if (entryPoint === 'inspector') await session.user.click(screen.getByRole('button', { name: 'Component options' }));
  await session.user.keyboard('{ArrowDown}');
  expect(
    screen.getByRole('menuitem', { name: entryPoint === 'inspector' ? 'Open inspector' : 'Open properties' })
  ).toHaveFocus();
};

describe.each(['canvas', 'inspector'])('%s component menu keyboard ownership', (entryPoint) => {
  // Break this catches: focused menu keys reach canvas movement, deletion, or selection shortcuts.
  test.each(['{ArrowRight}', '{ArrowLeft}', '{Backspace}'])(
    'CMENU-09 %s leaves canvas layout, selection and history unchanged',
    async (keys) => {
      const session = await prepare();
      await openMenu(session, entryPoint);
      await session.user.keyboard(keys);
      expect(session.store.read((state) => state.getCurrentPageComponents().c1.layouts.desktop)).toEqual({
        left: 4,
        top: 20,
        width: 8,
        height: 40,
      });
      expect(session.store.read((state) => state.selectedComponents)).toEqual(['c1']);
      expect(session.store.read((state) => state.showWidgetDeleteConfirmation)).toBe(false);
      expect(session.store.read((state) => state.canUndo)).toBe(false);
      expect(
        screen.getByRole('menuitem', { name: entryPoint === 'inspector' ? 'Open inspector' : 'Open properties' })
      ).toHaveFocus();

      await session.user.keyboard('{Escape}');
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      await session.user.click(screen.getByRole('button', { name: 'Canvas component' }));
      await session.user.keyboard('{ArrowRight}');
      expect(session.store.read((state) => state.getCurrentPageComponents().c1.layouts.desktop.left)).toBe(5);
      await session.user.keyboard('{Control>}z{/Control}');
      expect(session.store.read((state) => state.getCurrentPageComponents().c1.layouts.desktop.left)).toBe(4);
    }
  );

  // Break this catches: document-level Undo/Redo listeners bypass menu keyboard ownership.
  test.each([
    ['undo', '{Control>}z{/Control}', 5, 4],
    ['redo', '{Control>}{Shift>}z{/Shift}{/Control}', 4, 5],
  ])('CMENU-10 %s resumes only after the menu closes', async (operation, keys, whileOpen, afterClose) => {
    const session = await prepare();
    await session.store.act('setComponentLayout', { c1: { left: 5 } }, undefined, 'canvas', {
      saveAfterAction: false,
    });
    if (operation === 'redo') await session.store.act('handleUndo');
    await openMenu(session, entryPoint);
    await session.user.keyboard(keys);
    expect(session.store.read((state) => state.getCurrentPageComponents().c1.layouts.desktop.left)).toBe(whileOpen);
    await session.user.keyboard('{Escape}');
    await session.user.click(screen.getByRole('button', { name: 'Canvas component' }));
    await session.user.keyboard(keys);
    expect(session.store.read((state) => state.getCurrentPageComponents().c1.layouts.desktop.left)).toBe(afterClose);
  });
});
