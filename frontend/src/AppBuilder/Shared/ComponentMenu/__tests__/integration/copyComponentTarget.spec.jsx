import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import _useStore from '@/AppBuilder/_stores/store';
import { AppBuilderTestSession, defineAppBuilderScenario, componentDefinition, seedApp } from '@/test/app-builder';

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

// Break this catches: explicit duplicate follows an unrelated canvas selection or copies browser text instead.
test('CMENU-02 Duplicate targets its component even with text and another component selected', async () => {
  const session = new AppBuilderTestSession({
    scenario: defineAppBuilderScenario({
      ...scenario,
      capabilities: {
        ...scenario.capabilities,
        network: [{ method: 'put', url: '*/v2/apps/*/versions/*/components/batch', json: {} }],
      },
    }),
  });
  seedApp({
    c1: componentDefinition('c1', 'text1', 'Text', { text: { value: 'Target content' } }),
    c2: componentDefinition('c2', 'text2', 'Text', { text: { value: 'Other content' } }),
  });
  await session.store.act('setSelectedComponents', ['c2']);
  session.render(<span>Selected browser text</span>);
  const range = document.createRange();
  range.selectNodeContents(screen.getByText('Selected browser text'));
  window.getSelection().addRange(range);
  const { copyComponents } = require('@/AppBuilder/AppCanvas/copyPasteWidgetsUtils');
  await session.store.act(async () => copyComponents({ isCloning: true, componentIds: ['c1'] }));
  const added = session.store.read((s) =>
    Object.entries(s.getCurrentPageComponents()).filter(([id]) => !['c1', 'c2'].includes(id))
  );
  expect(added).toHaveLength(1);
  expect(added[0][1].component.definition.properties.text.value).toBe('Target content');
});

// Break this catches: duplicate leaves the source selected or scrolls to the source instead of the new component.
test.each([
  ['menu', 'single'],
  ['keyboard', 'single'],
  ['menu', 'container'],
  ['keyboard', 'group'],
  ['menu', 'changed selection'],
  ['menu', 'changed page'],
])('CMENU-12 %s duplication handles %s selection and reveal', async (entry, shape) => {
  const session = new AppBuilderTestSession({
    scenario: defineAppBuilderScenario({
      ...scenario,
      capabilities: {
        ...scenario.capabilities,
        network: [{ method: 'put', url: '*/v2/apps/*/versions/*/components/batch', json: {} }],
      },
    }),
  });
  const originals = { c1: componentDefinition('c1', 'text1', shape === 'container' ? 'Container' : 'Text') };
  if (shape === 'group' || shape === 'container') {
    originals.c2 = componentDefinition('c2', 'text2', 'Text');
    if (shape === 'container') originals.c2.component.parent = 'c1';
  }
  seedApp(originals);
  await session.store.act('setSelectedComponents', shape === 'group' ? ['c1', 'c2'] : ['c1']);
  let nextFrame;
  const frame = jest.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    nextFrame = callback;
    return 1;
  });
  try {
    const { copyComponents } = require('@/AppBuilder/AppCanvas/copyPasteWidgetsUtils');
    await session.store.act(async () =>
      copyComponents({
        isCloning: true,
        ...(entry === 'menu' ? { componentIds: ['c1'] } : {}),
      })
    );
    await waitFor(() =>
      expect(session.store.read((s) => Object.keys(s.getCurrentPageComponents()))).toHaveLength(
        Object.keys(originals).length * 2
      )
    );
    const added = session.store.read((s) =>
      Object.entries(s.getCurrentPageComponents()).filter(([id]) => !originals[id])
    );
    const expectedIds = added
      .filter(([, definition]) => shape !== 'container' || definition.component.component === 'Container')
      .map(([id]) => id);
    const newId = expectedIds[0];
    // Supply the browser element that the canvas mounts for the created component.
    session.render(<div id={newId} data-testid="duplicate" />);
    const scroll = jest.spyOn(screen.getByTestId('duplicate'), 'scrollIntoView');
    await waitFor(() => expect(session.store.read((s) => s.getSelectedComponents())).toEqual(expectedIds));
    if (shape === 'changed selection') await session.store.act('setSelectedComponents', ['c1']);
    if (shape === 'changed page') await session.store.act('setCurrentPageId', 'another-page');
    nextFrame();
    if (shape === 'changed page') {
      expect(scroll).not.toHaveBeenCalled();
    } else if (shape === 'changed selection') {
      expect(scroll).not.toHaveBeenCalled();
      expect(session.store.read((s) => s.getSelectedComponents())).toEqual(['c1']);
    } else {
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'nearest' });
      expect(session.store.read((s) => s.getSelectedComponents())).toEqual(expectedIds);
    }
  } finally {
    frame.mockRestore();
  }
});
