import React, { useRef } from 'react';
import { fireEvent, screen } from '@testing-library/react';
import _useStore from '@/AppBuilder/_stores/store';
import { AppBuilderTestSession, componentDefinition, seedApp } from '@/test/app-builder';
import ComponentMenuBody from '../../ComponentMenu';
import ComponentMenuOverlay from '../../ComponentMenuOverlay';

const ComponentMenu = (props) => (
  <ComponentMenuOverlay position={{ x: 20, y: 30 }} onClose={props.onClose}>
    <ComponentMenuBody {...props} />
  </ComponentMenuOverlay>
);
import { useComponentContextMenu } from '../../useComponentContextMenu';

function ModuleCanvas() {
  const canvasRef = useRef(null);
  const menu = useComponentContextMenu({ enabled: true, canvasRef });
  return (
    <div ref={canvasRef} data-testid="canvas" {...menu.canvasHandlers}>
      <div className="moveable-box" widgetid="module-root" component-type="ModuleContainer">
        <span>Module root</span>
        <div className="moveable-box" widgetid="child" component-type="Button">
          <span>Module child</span>
        </div>
      </div>
      {menu.target && <ComponentMenu target={menu.target} onClose={menu.close} />}
    </div>
  );
}

const prepare = async () => {
  const session = new AppBuilderTestSession({ scenario: { surface: 'app-editor', capabilities: {} } });
  const child = componentDefinition('child', 'button1', 'Button');
  seedApp({
    'module-root': componentDefinition('module-root', 'ModuleContainer', 'ModuleContainer'),
    child: { ...child, component: { ...child.component, parent: 'module-root' } },
  });
  await session.store.act('setCurrentMode', 'edit');
  await session.store.act('setSelectedComponents', ['module-root']);
  await session.store.act('resetUndoRedoStack');
  return session;
};

// Break this catches: right-click or the selected-wrapper keyboard fallback exposes root Duplicate/Delete.
test.each(['right-click', 'keyboard fallback'])(
  'CMENU-11 the protected module root has no component menu through %s',
  async (entry) => {
    const session = await prepare();
    session.render(<ModuleCanvas />);
    if (entry === 'right-click') fireEvent.contextMenu(screen.getByText('Module root'));
    else fireEvent.keyDown(screen.getByTestId('canvas'), { key: 'F10', code: 'F10', shiftKey: true });
    expect(screen.queryByRole('menuitem', { name: 'Open properties' })).not.toBeInTheDocument();
    expect(session.store.read((state) => state.selectedComponents)).toEqual(['module-root']);
    expect(session.store.read((state) => state.canUndo)).toBe(false);
    fireEvent.contextMenu(screen.getByText('Module child'));
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).not.toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: 'Delete' })).not.toHaveAttribute('aria-disabled', 'true');
    await session.user.click(screen.getByRole('menuitem', { name: 'Open properties' }));
    expect(session.store.read((state) => state.rightPanelSubject)).toEqual({ type: 'component', id: 'child' });
  }
);

// Break this catches: direct shared-menu rendering bypasses the module-root restriction.
test('CMENU-12 the shared menu rejects a captured module-root target', async () => {
  const session = await prepare();
  const target = session.store.read((state) => ({
    componentId: 'module-root',
    moduleId: 'canvas',
    pageId: state.getCurrentPageId(),
    versionId: state.currentVersionId,
  }));
  session.render(<ComponentMenu target={target} onClose={() => {}} />);
  expect(screen.queryByRole('menuitem', { name: 'Open properties' })).not.toBeInTheDocument();
});
