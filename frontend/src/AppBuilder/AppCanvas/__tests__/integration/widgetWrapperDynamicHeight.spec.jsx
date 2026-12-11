/**
 * The canvas box WidgetWrapper draws for a widget that sizes to its content: in the viewer and the editor alike it is
 * drawn at height: auto, so it follows what the widget draws (dynamicHeightPolicy.boxFollowsContent). A container
 * keeps the height the engine works out from its children. A hidden widget is not drawn in the viewer, and is drawn as
 * a thin strip in the editor, whatever its content.
 */
import React from 'react';
import { waitFor } from '@testing-library/react';
import WidgetWrapper from '@/AppBuilder/AppCanvas/WidgetWrapper';
import useStore from '@/AppBuilder/_stores/store';
import {
  AppBuilderTestSession,
  defineAppBuilderScenario,
  seedApp,
  componentDefinition,
  binding,
} from '@/test/app-builder';

const scenario = defineAppBuilderScenario({
  id: 'widget-wrapper-dynamic-height',
  name: 'Canvas box of a widget that sizes to its content',
  primarySeam: 'rtl',
  surface: 'released-viewer',
  edition: 'ce',
  environment: 'development',
  layout: 'desktop',
  version: 'released',
  transferPath: 'not-applicable',
  access: 'authenticated',
  // A Container draws a drop target, so the session needs the real DndProvider.
  capabilities: { observers: true, dnd: true, media: { matches: false } },
});

const DH = { dynamicHeight: binding('{{true}}') };

const seedOne = (id, type, properties) => {
  const definition = componentDefinition(id, id, type, properties);
  definition.layouts = { desktop: { top: 0, left: 0, width: 10, height: 120 } };
  seedApp({ [id]: definition });
};

describe('the canvas box of a widget that sizes to its content', () => {
  let session;
  const renderIn = (mode, id, flexProps = {}) => {
    const state = useStore.getState();
    state.setEditorLoading(false, 'canvas');
    state.setCurrentMode(mode, 'canvas');
    session.render(
      <WidgetWrapper
        id={id}
        moduleId="canvas"
        mode={mode}
        currentLayout="desktop"
        gridWidth={20}
        inCanvas
        onOptionChange={() => {}}
        onOptionsChange={() => {}}
        {...flexProps}
      />
    );
  };
  const box = (id) => document.querySelector(`.ele-${id}`);

  beforeEach(() => {
    session = new AppBuilderTestSession({ scenario });
  });

  it('[DynamicHeight-BOX-001] follows the content of an Html widget in the viewer', async () => {
    seedOne('html1', 'Html', { ...DH, rawHtml: binding('<p>Hello</p>') });
    renderIn('view', 'html1');
    await waitFor(() => expect(box('html1')).toHaveStyle({ height: 'auto' }));
  });

  it('[DynamicHeight-BOX-002] follows the content of a Text widget in the viewer, as before', async () => {
    seedOne('text1', 'Text', { ...DH, text: binding('Hello') });
    renderIn('view', 'text1');
    await waitFor(() => expect(box('text1')).toHaveStyle({ height: 'auto' }));
  });

  it('[DynamicHeight-BOX-003] keeps the layout height with Dynamic height off', async () => {
    seedOne('html1', 'Html', { rawHtml: binding('<p>Hello</p>') });
    renderIn('view', 'html1');
    await waitFor(() => expect(box('html1')).toHaveStyle({ height: '120px' }));
  });

  it('[DynamicHeight-BOX-004] keeps the layout height of a container, which is sized from its children', async () => {
    seedOne('container1', 'Container', DH);
    renderIn('view', 'container1');
    await waitFor(() => expect(box('container1')).toHaveStyle({ height: '120px' }));
  });

  it('[DynamicHeight-BOX-005] follows the content in the editor, as in the viewer', async () => {
    seedOne('html1', 'Html', { ...DH, rawHtml: binding('<p>Hello</p>') });
    renderIn('edit', 'html1');
    await waitFor(() => expect(box('html1')).toHaveStyle({ height: 'auto' }));
  });

  it('[DynamicHeight-BOX-006] lets the slot of a FlexContainer child follow its content, not its measured height', async () => {
    seedOne('text1', 'Text', { ...DH, text: binding('Hello') });
    useStore.getState().setTemporaryLayouts({ text1: { height: 300 } });
    renderIn('view', 'text1', { layoutMode: 'flex', flexDirection: 'column', containerWidth: 600 });
    await waitFor(() => expect(box('text1')).toHaveStyle({ flex: '0 0 auto', height: 'auto', minHeight: '120px' }));
  });
  it('[DynamicHeight-BOX-011] stays a thin strip in the editor while hidden, whatever its content', async () => {
    seedOne('text1', 'Text', { ...DH, text: binding('Hello'), visibility: binding('{{false}}') });
    renderIn('edit', 'text1');
    await waitFor(() => expect(box('text1')).toHaveStyle({ height: '0px' }));
  });

  it('[DynamicHeight-BOX-012] lets the slot of a FlexContainer child follow its content in the editor', async () => {
    seedOne('text1', 'Text', { ...DH, text: binding('Hello') });
    renderIn('edit', 'text1', { layoutMode: 'flex', flexDirection: 'column', containerWidth: 600 });
    await waitFor(() => expect(box('text1')).toHaveStyle({ flex: '0 0 auto', height: 'auto', minHeight: '120px' }));
  });

  it('[DynamicHeight-BOX-013] keeps a hidden FlexContainer child a thin strip in the editor', async () => {
    seedOne('text1', 'Text', { ...DH, text: binding('Hello'), visibility: binding('{{false}}') });
    renderIn('edit', 'text1', { layoutMode: 'flex', flexDirection: 'column', containerWidth: 600 });
    // The strip is the slot's 0px basis; following its content would size the slot from the widget instead.
    await waitFor(() => expect(box('text1')).toHaveStyle({ flex: '0 0 0px' }));
    expect(box('text1').style.height).not.toBe('auto');
    expect(box('text1').style.minHeight).not.toBe('120px');
  });

  it('[DynamicHeight-BOX-014] is drawn in the editor at the top the engine placed it at', async () => {
    seedOne('html1', 'Html', { ...DH, rawHtml: binding('<p>Hello</p>') });
    useStore.getState().setTemporaryLayouts({ html1: { top: 200, height: 300 } });
    renderIn('edit', 'html1');
    await waitFor(() => expect(box('html1')).toHaveStyle({ transform: 'translate(0px, 200px)' }));
  });

  it('[DynamicHeight-BOX-015] says whether it follows its content, for Grid to hand a resized box back to React', async () => {
    // Grid clears the height Moveable left on a box that follows its content after a resize (releaseResizedBox).
    seedOne('html1', 'Html', { ...DH, rawHtml: binding('<p>Hello</p>') });
    renderIn('edit', 'html1');
    await waitFor(() => expect(box('html1')).toHaveAttribute('data-follows-content', 'true'));

    seedOne('html2', 'Html', { rawHtml: binding('<p>Hello</p>') });
    renderIn('edit', 'html2');
    await waitFor(() => expect(box('html2')).toHaveAttribute('data-follows-content', 'false'));
  });

  // A selected widget that grows with its content shows its minimum height (D11): the height it is saved at, which its
  // content can draw it taller than.
  const marker = (id) => box(id).querySelector('[data-minimum-marker]');
  const select = (id) => useStore.setState({ selectedComponents: [id] });

  it('[DynamicHeight-MINMARK-001] marks the minimum on a selected widget, at its saved height, however tall it is drawn', async () => {
    seedOne('text1', 'Text', { ...DH, text: binding('Hello') });
    useStore.getState().setTemporaryLayouts({ text1: { top: 0, height: 300 } });
    select('text1');
    renderIn('edit', 'text1');
    await waitFor(() => expect(marker('text1')).not.toBeNull());
    expect(marker('text1').style.top).toBe('120px');
    expect(marker('text1').textContent).toBe('Min 120');
  });

  it('[DynamicHeight-MINMARK-002] marks nothing on a widget that is not selected, or with Dynamic height off', async () => {
    seedOne('text1', 'Text', { ...DH, text: binding('Hello') });
    select('other');
    renderIn('edit', 'text1');
    await waitFor(() => expect(box('text1')).not.toBeNull());
    expect(marker('text1')).toBeNull();

    seedOne('text2', 'Text', { text: binding('Hello') });
    select('text2');
    renderIn('edit', 'text2');
    await waitFor(() => expect(box('text2')).not.toBeNull());
    expect(marker('text2')).toBeNull();
  });

  it('[DynamicHeight-BOX-007] draws a container in a List view row at the height worked out for that row', async () => {
    // Its children are placed absolutely, so at height: auto the box would collapse to nothing.
    seedOne('accordion1', 'Accordion', DH);
    useStore.getState().setTemporaryLayouts({ 'accordion1-0': { top: 0, height: 293 } });
    renderIn('view', 'accordion1', { subContainerIndex: 0 });
    await waitFor(() => expect(box('accordion1')).toHaveStyle({ height: '293px' }));
  });

  it('[DynamicHeight-BOX-009] lets a Form generated from a JSON schema follow its content in the viewer', async () => {
    // Its fields are drawn one under another, not placed: unlike a Form holding widgets, its box can follow them.
    seedOne('form1', 'Form', { ...DH, generateFormFrom: binding('jsonSchema') });
    renderIn('view', 'form1');
    await waitFor(() => expect(box('form1')).toHaveStyle({ height: 'auto' }));
  });

  it('[DynamicHeight-BOX-010] keeps a Form holding widgets at the height worked out from them', async () => {
    seedOne('form1', 'Form', DH);
    renderIn('view', 'form1');
    await waitFor(() => expect(box('form1')).toHaveStyle({ height: '120px' }));
  });

  it('[DynamicHeight-BOX-008] lets a widget in a List view row follow its content', async () => {
    seedOne('text1', 'Text', { ...DH, text: binding('Hello') });
    renderIn('view', 'text1', { subContainerIndex: 0 });
    await waitFor(() => expect(box('text1')).toHaveStyle({ height: 'auto' }));
  });
});
