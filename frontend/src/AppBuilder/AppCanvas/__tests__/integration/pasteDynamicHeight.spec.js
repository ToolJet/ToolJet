/**
 * Paste and duplicate on a dynamic height canvas (dynamic height revamp C7, decision D2). A pasted widget goes to the
 * first free spot in what the editor draws, at or below where it is pasted, and is saved at the top that draws it
 * there; a copy of a grown widget is saved at the height it is drawn at.
 */
import { http, HttpResponse } from 'msw';
import config from 'config';
import '@/test/setupMsw';
import { server } from '@/test/msw/server';
import useStore from '@/AppBuilder/_stores/store';
import { useGridStore } from '@/_stores/gridStore';
import { pasteComponents } from '@/AppBuilder/AppCanvas/copyPasteWidgetsUtils';
import { addNewWidgetToTheEditor } from '@/AppBuilder/AppCanvas/appCanvasUtils';
import { seedApp, binding } from '@/test/app-builder';
import { flushDynamicHeight } from '@/AppBuilder/_stores/dynamicHeight/engine';
import { widget } from '@/AppBuilder/_stores/dynamicHeight/__tests__/integration/dynamicHeightPage';

const s = () => useStore.getState();
const pass = (changes) => flushDynamicHeight(useStore.getState, { changes });
const placeAll = () => flushDynamicHeight(useStore.getState, { fullModules: ['canvas'] });
const components = () => s().getCurrentPageComponents();
const drawnTop = (id) => s().temporaryLayouts[id]?.top ?? components()[id].layouts.desktop.top;

const DH = { dynamicHeight: binding('{{true}}') };

// The clipboard payload copyComponents() makes for one widget.
const copied = (id, { isCloning = false } = {}) => ({
  newComponents: [
    {
      component: components()[id].component,
      layouts: components()[id].layouts,
      parent: components()[id].component.parent,
      id,
      events: [],
    },
  ],
  isCut: false,
  isCloning,
  pageId: s().getCurrentPageId(),
});
const pastedId = (before) => Object.keys(components()).find((id) => !before.includes(id));
// The clipboard payload copyComponents() makes for several widgets.
const copiedGroup = (ids, { isCloning = false } = {}) => ({
  ...copied(ids[0], { isCloning }),
  newComponents: ids.map((id) => copied(id).newComponents[0]),
});
// The pasted copy of a widget of `type`.
const pastedOf = (before, type) =>
  Object.keys(components()).find((id) => !before.includes(id) && components()[id].component.component === type);

describe('paste on a dynamic height canvas', () => {
  beforeEach(() => {
    server.use(
      http.put(`${config.apiUrl}/v2/apps/:appId/versions/:versionId/components/batch`, () => HttpResponse.json({}))
    );
    useGridStore.setState({ subContainerWidths: { canvas: 20 } });
    // t (columns 0–19) is saved at 0–40 and grows to 0–90; b is a button far away.
    seedApp({
      t: widget('t', 'Text', { top: 0, left: 0, width: 20, properties: DH }),
      b: widget('b', 'Button', { top: 400, left: 30, width: 10 }),
    });
    pass([{ id: 't', height: 90 }]);
  });

  it('[DynamicHeight-PASTE-001] pastes at the first free spot below the click in what is drawn, not what is saved', async () => {
    // Pasted at 60, on t's grown part: the saved layout says that spot is free, but t is drawn over it down to 90.
    s().setLastCanvasClickPosition({ x: 0, y: 60 });
    const before = Object.keys(components());
    await pasteComponents(undefined, copied('b'));
    const id = pastedId(before);
    placeAll();
    expect(drawnTop(id)).toBe(90);
    expect(components()[id].layouts.desktop.top).toBe(40);
  });

  it('[DynamicHeight-PASTE-002] duplicates a grown widget at the height it is drawn at, under itself (D2)', async () => {
    s().setLastCanvasClickPosition(null);
    const before = Object.keys(components());
    await pasteComponents(undefined, copied('t', { isCloning: true }));
    const id = pastedId(before);
    expect(components()[id].layouts.desktop.height).toBe(90);
    placeAll();
    expect(drawnTop(id)).toBe(90);
  });

  it('[DynamicHeight-PASTE-004] pastes a group with the gaps it is drawn with, a grown widget at its grown height', async () => {
    // t is drawn at 0–90 and x (columns 0–9) 20 px under it, at 110. Pasted at 600, below everything.
    seedApp({
      t: widget('t', 'Text', { top: 0, left: 0, width: 20, properties: DH }),
      x: widget('x', 'Button', { top: 60, left: 0, width: 10 }),
    });
    pass([{ id: 't', height: 90 }]);
    s().setLastCanvasClickPosition({ x: 0, y: 600 });
    const before = Object.keys(components());
    await pasteComponents(undefined, copiedGroup(['t', 'x']));
    const [tCopy, xCopy] = [pastedOf(before, 'Text'), pastedOf(before, 'Button')];
    placeAll();
    expect(components()[tCopy].layouts.desktop.height).toBe(90);
    expect(drawnTop(tCopy)).toBe(600);
    expect(drawnTop(xCopy)).toBe(710);
  });

  it('[DynamicHeight-PASTE-005] duplicates a group under itself, as it is drawn', async () => {
    // t is drawn at 0–90 and x (columns 0–9) at 110–150: the copies go under x, with the same 20 px gap.
    seedApp({
      t: widget('t', 'Text', { top: 0, left: 0, width: 20, properties: DH }),
      x: widget('x', 'Button', { top: 60, left: 0, width: 10 }),
    });
    pass([{ id: 't', height: 90 }]);
    s().setLastCanvasClickPosition(null);
    const before = Object.keys(components());
    await pasteComponents(undefined, copiedGroup(['t', 'x'], { isCloning: true }));
    const [tCopy, xCopy] = [pastedOf(before, 'Text'), pastedOf(before, 'Button')];
    placeAll();
    expect(drawnTop(tCopy)).toBe(150);
    expect(drawnTop(xCopy)).toBe(260);
  });

  it('[DynamicHeight-PASTE-003] pastes at the click as before where nothing grew', async () => {
    seedApp({
      t: widget('t', 'Text', { top: 0, left: 0, width: 20 }),
      b: widget('b', 'Button', { top: 400, left: 30, width: 10 }),
    });
    useStore.setState({ temporaryLayouts: {} });
    s().setLastCanvasClickPosition({ x: 0, y: 60 });
    const before = Object.keys(components());
    await pasteComponents(undefined, copied('b'));
    const id = pastedId(before);
    expect(components()[id].layouts.desktop).toMatchObject({ top: 60, height: 40 });
  });
});

describe('a widget added from the component panel on a dynamic height canvas', () => {
  // The page canvas, 860 px wide (20 px columns), and a Button dropped from the panel with its top at `top`.
  const dropAt = (top) => {
    const canvas = document.createElement('div');
    canvas.id = 'real-canvas';
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 860, height: 2000 });
    document.body.appendChild(canvas);
    useGridStore.setState({
      subContainerWidths: { canvas: 20 },
      ghostDragPosition: { e: {}, frozenTargetRect: { left: 0, top } },
    });
    return addNewWidgetToTheEditor('Button', 'desktop', canvas, 'canvas');
  };

  afterEach(() => document.getElementById('real-canvas')?.remove());

  it('[DynamicHeight-ADD-001] saves it at the top that draws it where it was dropped, under a grown widget', () => {
    // t (columns 0–19) is saved at 0–40 and grows to 0–90. Dropped 20 px under its drawn bottom.
    seedApp({ t: widget('t', 'Text', { top: 0, left: 0, width: 20, properties: DH }) });
    pass([{ id: 't', height: 90 }]);
    expect(dropAt(110).layouts.desktop.top).toBe(60);
  });

  it('[DynamicHeight-ADD-002] saves it where it was dropped where nothing grew', () => {
    seedApp({ t: widget('t', 'Text', { top: 0, left: 0, width: 20 }) });
    useStore.setState({ temporaryLayouts: {} });
    expect(dropAt(110).layouts.desktop.top).toBe(110);
  });
});
