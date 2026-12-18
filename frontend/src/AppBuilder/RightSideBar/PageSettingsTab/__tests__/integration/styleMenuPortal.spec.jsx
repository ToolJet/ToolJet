/**
 * Page settings > Navigation menu > Style: near the bottom of the panel its options were cut off. The menu was drawn
 * inside the panel's scrolling area, which clips it, and react-select's automatic placement measures room against the
 * window, not that area, so it did not open upward either. Drawn on the page body, nothing clips it and the automatic
 * placement can flip it. jsdom has no layout: the drawn result was checked in a browser.
 */
import React from 'react';
import { act, fireEvent, within } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import { createAppBuilderControls } from '@/test/app-builder/controls';
import { render } from '@/test/test-utils';
import '@/AppBuilder/CodeEditor';
// Imported after the code editor: imported first, PageSettings enters the ColorSwatches import cycle before it resolves.
import { PageSettings } from '../../PageSettings';

const controls = createAppBuilderControls();

beforeEach(() => {
  controls.observers.install();
  const s = useStore.getState();
  act(() => {
    s.initializeDependencySlice('canvas');
    s.setPages([{ id: 'home-1', handle: 'home', name: 'Home', components: {} }], 'canvas');
    s.setCurrentPageId('home-1', 'canvas');
    s.setApp({ appId: 'app-1', appName: 'Test app', homePageId: 'home-1' }, 'canvas');
    s.setPageSettings(s.computePageSettings({ properties: { position: 'side', style: 'texticon' } }), 'canvas');
    s.setResolvedValueForOthers({ isPagesSidebarHidden: false }, 'canvas');
  });
});

afterEach(() => controls.restore());

test('the Style options open outside the panel’s scrolling area', () => {
  const { container, unmount } = render(
    <ModuleProvider moduleId="canvas" isModuleMode={false}>
      <PageSettings />
    </ModuleProvider>
  );
  try {
    const field = container.querySelector('[data-param="style"]');
    fireEvent.keyDown(field.querySelector('input'), { key: 'ArrowDown' });

    const option = within(document.body).getByText('Icon only');
    expect(field).not.toContainElement(option);
    expect(container).not.toContainElement(option);
  } finally {
    unmount();
  }
});
