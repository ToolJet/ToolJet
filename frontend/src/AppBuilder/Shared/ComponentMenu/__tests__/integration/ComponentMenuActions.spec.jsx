import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import _useStore from '@/AppBuilder/_stores/store';
import { AppBuilderTestSession, defineAppBuilderScenario, componentDefinition, seedApp } from '@/test/app-builder';
import { RIGHT_SIDE_BAR_TAB } from '@/AppBuilder/RightSideBar/rightSidebarConstants';
import ComponentMenuBody from '../../ComponentMenu';
import ComponentMenuOverlay from '../../ComponentMenuOverlay';

const ComponentMenu = (props) => (
  <ComponentMenuOverlay position={{ x: 20, y: 30 }} onClose={props.onClose}>
    <ComponentMenuBody {...props} />
  </ComponentMenuOverlay>
);

const scenario = defineAppBuilderScenario({
  id: 'component-menu-actions',
  name: 'Component menu target and guards',
  primarySeam: 'rtl',
  surface: 'app-editor',
  edition: 'ce',
  environment: 'development',
  layout: 'desktop',
  version: 'draft',
  transferPath: 'not-applicable',
  access: 'authenticated',
  capabilities: {},
});
const setup = async () => {
  const session = new AppBuilderTestSession({
    scenario: {
      ...scenario,
      capabilities: { network: [{ method: 'put', url: '*/v2/apps/*/versions/*/components/batch', json: {} }] },
    },
  });
  seedApp({
    c1: componentDefinition('c1', 'target', 'Text', { text: { value: 'Target content' } }),
    c2: componentDefinition('c2', 'selected', 'Text', { text: { value: 'Other content' } }),
  });
  await session.store.act('setSelectedComponents', ['c2']);
  const target = session.store.read((s) => ({
    componentId: 'c1',
    moduleId: 'canvas',
    pageId: s.getCurrentPageId(),
    versionId: s.currentVersionId,
  }));
  return { session, target };
};

// Break this catches: dependency navigation follows ambient canvas selection instead of the captured menu target.
test('CMENU-04 View dependencies opens the clicked target', async () => {
  const { session, target } = await setup();
  session.render(<ComponentMenu target={target} onClose={() => {}} />);
  await session.user.click(screen.getByRole('menuitem', { name: 'View dependencies' }));
  expect(session.store.read((s) => s.dependencyPanelSelection)).toEqual({ kind: 'component', id: 'c1' });
  expect(session.store.read((s) => s.selectedSidebarItem)).toBe('dependencies');
  expect(session.store.read((s) => s.isSidebarOpen)).toBe(true);
});

// Break this catches: Delete confirms a different component selected after the menu opened.
test('CMENU-05 Delete captures explicit IDs for the existing confirmation dialog', async () => {
  const { session, target } = await setup();
  session.render(<ComponentMenu target={target} onClose={() => {}} />);
  await session.user.click(screen.getByRole('menuitem', { name: 'Delete' }));
  expect(session.store.read((s) => s.widgetDeleteConfirmationTargets)).toEqual(['c1']);
  expect(session.store.read((s) => s.showWidgetDeleteConfirmation)).toBe(true);
  expect(session.store.read((s) => Object.keys(s.getCurrentPageComponents()))).toEqual(['c1', 'c2']);
});

// Break this catches: read-only versions either allow mutations or lose navigation from the context menu.
test('CMENU-06 read-only menu retains navigation and disables mutations', async () => {
  const { session, target } = await setup();
  await session.store.act('setIsEditorReadOnly', true);
  session.render(<ComponentMenu target={target} onClose={() => {}} />);
  expect(screen.getByText('This version is read-only.')).toBeVisible();
  expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveAccessibleDescription('This version is read-only.');
  for (const label of ['Duplicate', 'Component permission', 'Delete'])
    expect(screen.getByRole('menuitem', { name: label })).toHaveAttribute('aria-disabled', 'true');
  for (const label of ['Open properties', 'Open inspector', 'View dependencies'])
    expect(screen.getByRole('menuitem', { name: label })).not.toHaveAttribute('aria-disabled', 'true');
  await session.user.click(screen.getByRole('menuitem', { name: 'Open properties' }));
  expect(session.store.read((s) => s.rightPanelSubject)).toEqual({ type: 'component', id: 'c1' });
  expect(session.store.read((s) => s.isRightSidebarOpen)).toBe(true);
});

// Break this catches: a menu left open across a version change can act on the new version.
test('CMENU-07 a stale version target closes without offering actions', async () => {
  const { session, target } = await setup();
  const close = jest.fn();
  session.render(<ComponentMenu target={target} onClose={close} />);
  await session.store.act('setCurrentVersionId', 'another-version');
  expect(screen.queryByRole('menuitem', { name: 'Open properties' })).not.toBeInTheDocument();
  expect(close).toHaveBeenCalledTimes(1);
});

// Break this catches: the shared menu traps keyboard users or does not expose a predictable focus order.
test('CMENU-08 keyboard navigation starts at Properties and Tab dismisses the menu', async () => {
  const { session, target } = await setup();
  const close = jest.fn();
  session.render(<ComponentMenu target={target} onClose={close} />);
  await session.user.keyboard('{ArrowDown}');
  expect(screen.getByRole('menuitem', { name: 'Open properties' })).toHaveFocus();
  await session.user.keyboard('{ArrowDown}');
  expect(screen.getByRole('menuitem', { name: 'Open inspector' })).toHaveFocus();
  await session.user.keyboard('{End}');
  expect(screen.getByRole('menuitem', { name: 'Delete' })).toHaveFocus();
  await session.user.keyboard('{Tab}');
  expect(close).toHaveBeenCalledTimes(1);
});

// Break this catches: the menu ignores its captured target when Duplicate is clicked.
test('CMENU-15 menu Duplicate copies its target rather than the current selection', async () => {
  const { session, target } = await setup();
  session.render(<ComponentMenu target={target} onClose={() => {}} />);
  await session.user.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
  await waitFor(() => expect(session.store.read((s) => Object.keys(s.getCurrentPageComponents()))).toHaveLength(3));
  const added = session.store.read((s) =>
    Object.entries(s.getCurrentPageComponents()).filter(([id]) => !['c1', 'c2'].includes(id))
  );
  expect(added[0][1].component.definition.properties.text.value).toBe('Target content');
});

// Break this catches: Properties leaves a different right-panel tab active.
test('CMENU-16 Open properties switches the right panel from Query to Configuration', async () => {
  const { session, target } = await setup();
  await session.store.act('setActiveRightSideBarTab', RIGHT_SIDE_BAR_TAB.QUERY);
  session.render(<ComponentMenu target={target} onClose={() => {}} />);
  await session.user.click(screen.getByRole('menuitem', { name: 'Open properties' }));
  expect(session.store.read((s) => s.activeRightSideBarTab)).toBe(RIGHT_SIDE_BAR_TAB.CONFIGURATION);
});

// Break this catches: license gating is bypassed or disabled reasons can only be discovered by hovering unreachable rows.
test('CMENU-17 unlicensed permission stays disabled with a visible upgrade explanation', async () => {
  const { session, target } = await setup();
  session.render(<ComponentMenu target={target} onClose={() => {}} />);
  const permission = screen.getByRole('menuitem', { name: 'Component permission' });
  expect(permission).toHaveAttribute('aria-disabled', 'true');
  expect(screen.getByText('Component permissions require an upgraded plan.')).toBeVisible();
  expect(permission).toHaveAccessibleDescription('Component permissions require an upgraded plan.');
  expect(permission.querySelector('[data-upgrade-cue]')).not.toBeNull();
});
