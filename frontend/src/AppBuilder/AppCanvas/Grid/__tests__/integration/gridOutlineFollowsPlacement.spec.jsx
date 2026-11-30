/**
 * Grid keeps the selection outline on a widget that dynamic height moves or grows (useOutlinesFollowPlacement).
 *
 * Rendered with the real Moveable over two widget boxes, as groupAreaClickGridLines.spec.jsx does. jsdom lays nothing
 * out, so the boxes' sizes are given, and what is asserted is that Moveable measures the selected box again after a
 * dynamic height pass: that is what moves its outline in the browser.
 */
import React from 'react';
import { act, waitFor } from '@testing-library/react';
import { AppBuilderTestSession, defineAppBuilderScenario, seedApp, componentDefinition } from '@/test/app-builder';
import useStore from '@/AppBuilder/_stores/store';
import Grid from '../../Grid';

const scenario = defineAppBuilderScenario({
  id: 'grid-outline-follows-placement',
  name: 'Grid selection outline after a dynamic height pass',
  primarySeam: 'rtl',
  surface: 'app-editor',
  edition: 'ce',
  environment: 'development',
  layout: 'desktop',
  version: 'draft',
  transferPath: 'not-applicable',
  access: 'authenticated',
  capabilities: { observers: true },
});

const button = (id) => {
  const definition = componentDefinition(id, id, 'Button');
  definition.component.definition.others = { showOnDesktop: { value: '{{true}}' } };
  return definition;
};

const RECTS = {
  canvas: { left: 0, top: 0, width: 1000, height: 1000 },
  btnA: { left: 100, top: 100, width: 100, height: 40 },
  btnB: { left: 300, top: 200, width: 100, height: 40 },
};

const rectOf = ({ left, top, width, height }) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
  x: left,
  y: top,
  toJSON() {},
});

// The canvas as AppCanvas draws it: its scroll port (`.canvas-content`, where snap guidelines look for what is in
// view), the real canvas, and the widget boxes WidgetWrapper renders and Moveable targets (`.ele-<id>`).
const Canvas = () => (
  <div className="canvas-content" data-rect="canvas">
    <div id="real-canvas" className="real-canvas" data-rect="canvas">
      <div id="btnA" widgetid="btnA" className="moveable-box target ele-btnA" data-rect="btnA" />
      <div id="btnB" widgetid="btnB" className="moveable-box target ele-btnB" data-rect="btnB" />
    </div>
  </div>
);

describe('Grid: the selection outline after a dynamic height pass', () => {
  let measured; // box → how many times Moveable measured it
  let restore;

  beforeEach(async () => {
    measured = { btnA: 0, btnB: 0 };
    const original = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      const key = this.getAttribute?.('data-rect');
      if (key in measured) measured[key] += 1;
      return key ? rectOf(RECTS[key]) : original.call(this);
    };
    restore = () => {
      Element.prototype.getBoundingClientRect = original;
    };

    const session = new AppBuilderTestSession({ scenario });
    const store = seedApp({ btnA: button('btnA'), btnB: button('btnB') });
    store().setEditorLoading(false, 'canvas');
    store().setCurrentMode('edit', 'canvas');
    await session.store.act('setSelectedComponents', ['btnA']);

    session.render(
      <>
        <Canvas />
        <Grid gridWidth={1000 / 43} currentLayout="desktop" mainCanvasWidth={1000} />
      </>
    );
    await waitFor(() => expect(document.querySelector('.moveable-control-box')).not.toBeNull());
  }, 30000); // the first mount loads Grid's module graph cold

  afterEach(() => restore());

  test('[Grid-OUTLINE-006] Moveable measures the selected widget again after a pass, and not the others', () => {
    measured = { btnA: 0, btnB: 0 };
    // The selected widget grew; a dynamic height pass writes where it is drawn now.
    RECTS.btnA = { ...RECTS.btnA, height: 140 };
    act(() => useStore.getState().setTemporaryLayouts({ btnA: { top: 100, height: 140 } }));
    expect(measured.btnA).toBeGreaterThan(0);
    expect(measured.btnB).toBe(0);
  });
});
