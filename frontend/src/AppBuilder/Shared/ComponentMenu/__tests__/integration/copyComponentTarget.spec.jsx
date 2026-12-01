import React from 'react';
import { screen } from '@testing-library/react';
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
