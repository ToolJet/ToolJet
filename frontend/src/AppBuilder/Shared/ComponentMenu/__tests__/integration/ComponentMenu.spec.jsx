import React from 'react';
import { screen } from '@testing-library/react';
import _useStore from '@/AppBuilder/_stores/store';
import { AppBuilderTestSession, defineAppBuilderScenario, componentDefinition, seedApp } from '@/test/app-builder';
import ComponentMenu from '../../ComponentMenu';
import ComponentMenuOverlay from '../../ComponentMenuOverlay';
import { Inspector } from '@/AppBuilder/RightSideBar/Inspector/Inspector';

const scenario = defineAppBuilderScenario({
  id: 'component-menu',
  name: 'Component menu actions',
  primarySeam: 'rtl',
  surface: 'app-editor',
  edition: 'ce',
  environment: 'development',
  layout: 'desktop',
  version: 'draft',
  transferPath: 'not-applicable',
  access: 'authenticated',
  capabilities: { observers: true, media: { matches: false } },
});

// Break this catches: redundant Properties/Rename actions return to the Inspector menu or other shared actions disappear.
test('CMENU-01 Inspector options omit Properties and Rename while retaining shared actions', async () => {
  const session = new AppBuilderTestSession({ scenario });
  seedApp({ c1: componentDefinition('c1', 'text1', 'Text', { text: { value: 'Hello' } }) });
  await session.store.act('setSelectedComponents', ['c1']);
  session.render(
    <Inspector
      selectedComponentId="c1"
      darkMode={false}
      pages={[]}
      componentDefinitionChanged={() => {}}
      handleRightSidebarToggle={() => {}}
    />
  );
  await session.user.click(screen.getByRole('button', { name: 'Component options' }));
  expect(screen.queryByRole('menuitem', { name: 'Open properties' })).not.toBeInTheDocument();
  expect(screen.queryByRole('menuitem', { name: 'Rename' })).not.toBeInTheDocument();
  expect(screen.getByRole('menuitem', { name: 'Open inspector' })).not.toHaveFocus();
  for (const item of screen.getAllByRole('menuitem')) {
    expect(item.querySelector('[aria-hidden="true"] svg')).not.toBeNull();
  }
  expect(screen.getByRole('menuitem', { name: 'View dependencies' })).toBeVisible();
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
    'Open inspector',
    'View dependencies',
    'Duplicate',
    'Component permission',
    'Delete',
  ]);
});

// Break this catches: choosing Properties for the same component leaves its previously active Styles tab showing.
test('CMENU-03 Open properties activates Properties even when the same component was on Styles', async () => {
  const session = new AppBuilderTestSession({ scenario });
  seedApp({ c1: componentDefinition('c1', 'text1', 'Text', { text: { value: 'Hello' } }) });
  await session.store.act('setSelectedComponents', ['c1']);
  const inspector = (
    <Inspector
      selectedComponentId="c1"
      darkMode={false}
      pages={[]}
      componentDefinitionChanged={() => {}}
      handleRightSidebarToggle={() => {}}
    />
  );
  session.render(<>{inspector}</>);
  await session.user.click(screen.getByRole('tab', { name: 'Styles' }));
  expect(screen.getByRole('tab', { name: 'Styles' })).toHaveAttribute('aria-selected', 'true');
  const target = session.store.read((s) => ({
    componentId: 'c1',
    moduleId: 'canvas',
    pageId: s.getCurrentPageId(),
    versionId: s.currentVersionId,
  }));
  session.render(
    <>
      {inspector}
      <ComponentMenuOverlay position={{ x: 20, y: 30 }} onClose={() => {}}>
        <ComponentMenu target={target} onClose={() => {}} />
      </ComponentMenuOverlay>
    </>
  );
  await session.user.click(screen.getByRole('menuitem', { name: 'Open properties' }));
  expect(screen.getByRole('tab', { name: 'Properties' })).toHaveAttribute('aria-selected', 'true');
  expect(session.store.read((s) => s.isRightSidebarOpen)).toBe(true);
});

function BlankCanvas() {
  const handleMouseUp = _useStore((s) => s.handleCanvasContainerMouseUp);
  return <div id="rm-container" data-testid="blank-canvas" onMouseUp={handleMouseUp} />;
}

// Break this catches: the Inspector popup disappears on pointerdown so a later mouseup clears the editing context.
test('CMENU-20 blank canvas dismisses the Inspector popup without clearing Properties', async () => {
  const session = new AppBuilderTestSession({ scenario });
  seedApp({ c1: componentDefinition('c1', 'text1', 'Text') });
  await session.store.act('setSelectedComponents', ['c1']);
  await session.store.act('setRightSidebarOpen', true);
  session.render(
    <>
      <BlankCanvas />
      <Inspector
        selectedComponentId="c1"
        darkMode={false}
        pages={[]}
        componentDefinitionChanged={() => {}}
        handleRightSidebarToggle={() => {}}
      />
    </>
  );
  await session.user.click(screen.getByRole('button', { name: 'Component options' }));
  await session.user.pointer({ target: screen.getByTestId('blank-canvas'), keys: '[MouseLeft>]' });
  expect(screen.getByRole('menu')).toHaveAttribute('data-inspector-popover');
  await session.user.pointer({ keys: '[/MouseLeft]' });
  expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  expect(session.store.read((s) => s.getSelectedComponents())).toEqual(['c1']);
  expect(session.store.read((s) => s.isRightSidebarOpen)).toBe(true);
});
