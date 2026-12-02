import React from 'react';
import { screen } from '@testing-library/react';
import _useStore from '@/AppBuilder/_stores/store';
import { AppBuilderTestSession, defineAppBuilderScenario, componentDefinition, seedApp } from '@/test/app-builder';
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

// Break this catches: the ellipsis loses Rename or lacks the navigation actions needed by both menu entry points.
test('CMENU-01 component options include Properties, Dependencies and Rename', async () => {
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
  expect(screen.getByRole('menuitem', { name: 'Open properties' })).toBeVisible();
  for (const item of screen.getAllByRole('menuitem')) {
    expect(item.querySelector('[aria-hidden="true"] svg')).not.toBeNull();
  }
  expect(screen.getByRole('menuitem', { name: 'View dependencies' })).toBeVisible();
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
    'Open properties',
    'Open inspector',
    'View dependencies',
    'Rename',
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
  session.render(
    <Inspector
      selectedComponentId="c1"
      darkMode={false}
      pages={[]}
      componentDefinitionChanged={() => {}}
      handleRightSidebarToggle={() => {}}
    />
  );
  await session.user.click(screen.getByRole('tab', { name: 'Styles' }));
  expect(screen.getByRole('tab', { name: 'Styles' })).toHaveAttribute('aria-selected', 'true');
  await session.user.click(screen.getByRole('button', { name: 'Component options' }));
  await session.user.click(screen.getByRole('menuitem', { name: 'Open properties' }));
  expect(screen.getByRole('tab', { name: 'Properties' })).toHaveAttribute('aria-selected', 'true');
  expect(session.store.read((s) => s.isRightSidebarOpen)).toBe(true);
});
