import React from 'react';
import { fireEvent, screen } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import { AppBuilderTestSession, seedApp, componentDefinition } from '@/test/app-builder';
import { useComponentContextMenu } from '../../useComponentContextMenu';

function Canvas({ enabled = true }) {
  const menu = useComponentContextMenu({ enabled, moduleId: 'canvas' });
  const selectedCount = useStore((state) => state.selectedComponents.length);
  return (
    <div data-testid="canvas" data-selected-count={selectedCount} {...menu.canvasHandlers}>
      <div className="moveable-box" widgetid="button" data-module-id="canvas" data-testid="component">
        <span>Button</span>
        <input aria-label="Editable value" />
      </div>
      {menu.target && (
        <div role="status">
          {menu.target.componentId}
          <button onClick={menu.close}>Close</button>
        </div>
      )}
    </div>
  );
}
const prepare = async () => {
  const session = new AppBuilderTestSession({ scenario: { surface: 'app-editor', capabilities: {} } });
  seedApp({ button: componentDefinition('button', 'button', 'Button') });
  await session.store.act('setRightSidebarOpen', false);
  await session.store.act('setCurrentMode', 'edit');
  await session.store.act('resetUndoRedoStack');
  return session;
};

// Break this catches: right click only affects an old selection or automatically opens the Properties sidebar.
test('CONTEXT-04 right click targets and selects the component without opening the sidebar; version change closes it', async () => {
  const session = await prepare();
  session.render(<Canvas />);
  expect(fireEvent.contextMenu(screen.getByText('Button'), { clientX: 120, clientY: 80 })).toBe(false);
  expect(screen.getByRole('status')).toHaveTextContent('button');
  expect(session.store.read((s) => s.selectedComponents)).toEqual(['button']);
  expect(screen.getByTestId('canvas')).toHaveAttribute('data-selected-count', '1');
  expect(session.store.read((s) => s.isRightSidebarOpen)).toBe(false);
  await session.store.act('setCurrentVersionId', 'new-version');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

// Break this catches: keyboard invocation is missing or native input right-click is intercepted.
test('CONTEXT-05 keyboard context menu selects the target and preserves native input menus', async () => {
  const session = await prepare();
  session.render(<Canvas />);
  fireEvent.contextMenu(screen.getByRole('textbox', { name: 'Editable value' }));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  fireEvent.keyDown(screen.getByTestId('component'), { key: 'F10', shiftKey: true });
  expect(screen.getByRole('status')).toHaveTextContent('button');
  await session.user.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.keyDown(screen.getByTestId('component'), { key: 'ContextMenu' });
  expect(screen.getByRole('status')).toHaveTextContent('button');
});

// Break this catches: installing editor menu handling changes the Viewer.
test('CONTEXT-06 view mode leaves the native context menu and component selection alone', async () => {
  const session = await prepare();
  session.render(<Canvas enabled={false} />);
  fireEvent.contextMenu(screen.getByTestId('component'));
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(session.store.read((s) => s.selectedComponents)).toEqual([]);
});

// Break this catches: opening Inspector's ellipsis leaves a second canvas menu on screen.
test('CONTEXT-08 only one component menu is open and opening it does not add undo history', async () => {
  const session = await prepare();
  session.render(<Canvas />);
  fireEvent.contextMenu(screen.getByTestId('component'));
  expect(screen.getByRole('status')).toHaveTextContent('button');
  expect(session.store.read((s) => s.canUndo)).toBe(false);
  await session.store.act('setComponentMenuOwner', 'inspector');
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

// Break this catches: a nested click selects its parent or an embedded module's internal component.
test('CONTEXT-13 nested components and embedded module instances select the correct editor target', async () => {
  const session = await prepare();
  seedApp({
    button: componentDefinition('button', 'button', 'Button'),
    container: componentDefinition('container', 'container', 'Container'),
    module: componentDefinition('module', 'module', 'ModuleViewer'),
  });
  function NestedCanvas() {
    const menu = useComponentContextMenu({ enabled: true });
    return (
      <div {...menu.canvasHandlers}>
        <div className="moveable-box" widgetid="container">
          <div className="moveable-box" widgetid="button">
            <span>Nested child</span>
          </div>
        </div>
        <div className="moveable-box" widgetid="module" component-type="ModuleViewer">
          <div widgetid="internal">
            <span>Module child</span>
            <input aria-label="Module input" />
          </div>
        </div>
        {menu.target && <output aria-label="Menu target">{menu.target.componentId}</output>}
      </div>
    );
  }
  session.render(<NestedCanvas />);
  fireEvent.contextMenu(screen.getByText('Nested child'));
  expect(session.store.read((s) => s.selectedComponents)).toEqual(['button']);
  expect(screen.getByLabelText('Menu target')).toHaveTextContent('button');
  fireEvent.contextMenu(screen.getByText('Module child'));
  expect(session.store.read((s) => s.selectedComponents)).toEqual(['module']);
  expect(screen.getByLabelText('Menu target')).toHaveTextContent('module');
  expect(session.store.read((s) => s.isRightSidebarOpen)).toBe(false);
  fireEvent.contextMenu(screen.getByRole('textbox', { name: 'Module input' }));
  expect(session.store.read((s) => s.selectedComponents)).toEqual(['module']);
});

// Break this catches: Moveable's group overlay hides the component under the pointer from context-menu targeting.
test.each(['component', 'input', 'mirrored', 'blank'])(
  'CONTEXT-14 group overlay hit testing preserves %s targeting',
  async (hit) => {
    const session = await prepare();
    seedApp({
      button: componentDefinition('button', 'button', 'Button'),
      other: componentDefinition('other', 'other', 'Text'),
    });
    await session.store.act('setSelectedComponents', ['button', 'other']);
    function GroupCanvas() {
      const canvasRef = React.useRef(null);
      const menu = useComponentContextMenu({ enabled: true, canvasRef });
      return (
        <div ref={canvasRef} data-testid="blank" {...menu.canvasHandlers}>
          <div className="moveable-area" data-testid="overlay" />
          <div className="moveable-box" widgetid="button" data-testid="hit-component">
            <input data-testid="hit-input" />
            <div widgetid="mirror" data-testid="hit-mirrored" />
          </div>
          {menu.target && <output>{menu.target.componentId}</output>}
        </div>
      );
    }
    session.render(<GroupCanvas />);
    const original = document.elementsFromPoint;
    document.elementsFromPoint = jest.fn(() => [
      screen.getByTestId('overlay'),
      screen.getByTestId(hit === 'blank' ? 'blank' : `hit-${hit}`),
      screen.getByTestId('hit-component'),
    ]);
    try {
      const native = fireEvent.contextMenu(screen.getByTestId('overlay'), { clientX: 45, clientY: 50 });
      expect(native).toBe(hit !== 'component');
      expect(session.store.read((s) => s.getSelectedComponents())).toEqual(
        hit === 'component' ? ['button'] : ['button', 'other']
      );
      if (hit === 'component') expect(screen.getByRole('status')).toHaveTextContent('button');
      else expect(screen.queryByRole('status')).not.toBeInTheDocument();
      // A blank-canvas click must never invoke hit testing as a general fallback.
      document.elementsFromPoint.mockClear();
      expect(fireEvent.contextMenu(screen.getByTestId('blank'))).toBe(true);
      expect(document.elementsFromPoint).not.toHaveBeenCalled();
    } finally {
      document.elementsFromPoint = original;
    }
  }
);
