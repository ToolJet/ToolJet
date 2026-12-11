/**
 * Where a widget dropped on a dynamic height canvas is saved (decisions D2, D4, D5): at the top that draws it where it
 * was dropped, at the height it is drawn at, with every other widget kept where it is drawn.
 *
 * Runs on the real composed store, seeded through `seedApp`. A dynamic height pass draws the page first; the plan is
 * then applied with setComponentLayout and the page drawn again, as the editor does.
 */
import useStore from '@/AppBuilder/_stores/store';
import { seedApp, binding } from '@/test/app-builder';
import { flushDynamicHeight } from '../../engine';
import { landingTopFor, planGridDrop, planGridResize, planGroupDrop, planGroupResize } from '../../dropPlan';
import { uuid, widget } from './dynamicHeightPage';

const s = () => useStore.getState();
const pass = (changes) => flushDynamicHeight(useStore.getState, { changes });
const drawnTop = (id) =>
  s().temporaryLayouts[id]?.top ?? s().getCurrentPageComponents('canvas')[id].layouts.desktop.top;
const saved = (id) => s().getCurrentPageComponents('canvas')[id].layouts.desktop;

const DH = { dynamicHeight: binding('{{true}}') };
const FLEX = uuid(1);

// Saves a plan as Grid does, then draws the whole page again.
const drop = (id, plan, { left, width = 10 } = {}) => {
  s().setComponentLayout({ [id]: { top: plan.top, left, width, height: plan.height } }, null, 'canvas', {
    saveAfterAction: false,
    keepInPlace: plan.keepInPlace,
  });
  flushDynamicHeight(useStore.getState, { fullModules: ['canvas'] });
};

describe('dynamic height: where a dropped widget is saved', () => {
  // t (columns 0–19) is saved at 0–40 and grows to 0–90; x sits 20 px under it, pushed to 110; w is elsewhere.
  const page = (extra = {}) => {
    seedApp({
      t: widget('t', 'Text', { top: 0, left: 0, width: 20, properties: DH }),
      x: widget('x', 'Button', { top: 60, left: 0, width: 10 }),
      w: widget('w', 'Button', { top: 400, left: 30, width: 10 }),
      ...extra,
    });
    pass([{ id: 't', height: 90 }]);
  };

  it('[DynamicHeight-DROP-001] saves the top that draws a widget where it was dropped, under a grown widget', () => {
    page();
    // Dropped in column 10, 20 px under t's drawn bottom.
    const plan = planGridDrop(s(), { id: 'w', parent: null, left: 10, width: 10, visibleTop: 110 });
    expect(plan.top).toBe(60);
    drop('w', plan, { left: 10 });
    expect(drawnTop('w')).toBe(110);
  });

  it('[DynamicHeight-DROP-002] saves a moved widget at the height it has grown to (D2)', () => {
    page();
    const plan = planGridDrop(s(), { id: 't', parent: null, left: 20, width: 20, visibleTop: 0 });
    expect(plan.height).toBe(90);
  });

  it('[DynamicHeight-DROP-003] keeps the widgets a moved widget was pushing where they are drawn (D4)', () => {
    page();
    const plan = planGridDrop(s(), { id: 't', parent: null, left: 20, width: 20, visibleTop: 0 });
    // x was drawn at 110 only because t grew; without t above it, it is saved at 110 to stay there.
    expect(plan.keepInPlace).toEqual({ x: 110 });
    drop('t', plan, { left: 20, width: 20 });
    expect(drawnTop('x')).toBe(110);
  });

  it('[DynamicHeight-DROP-004] keeps the widgets under the spot it lands on where they are drawn (D4)', () => {
    // t covers columns 0–9 here. w lands across columns 5–14, 20 px under t's drawn bottom: saved at 60, pushed by
    // t's growth. y (columns 10–19, not under t) sits 20 px under where w is saved, so w would push it down by 50.
    page({
      t: widget('t', 'Text', { top: 0, left: 0, width: 10, properties: DH }),
      y: widget('y', 'Button', { top: 120, left: 10, width: 10 }),
    });
    const plan = planGridDrop(s(), { id: 'w', parent: null, left: 5, width: 10, visibleTop: 110 });
    expect(plan).toMatchObject({ top: 60, keepInPlace: { y: 70 } });
    drop('w', plan, { left: 5 });
    expect(drawnTop('w')).toBe(110);
    expect(drawnTop('y')).toBe(120);
  });

  it('[DynamicHeight-DROP-005] lands a drop on a grown widget’s top band at the first spot that works (D5)', () => {
    page();
    // Columns 10–19 are t's too; nothing under t there. A drop at 20 lands at 50.
    const plan = planGridDrop(s(), { id: 'w', parent: null, left: 10, width: 10, visibleTop: 20 });
    expect(plan).toMatchObject({ top: 0, renderedTop: 50 });
  });

  it('[DynamicHeight-DROP-006] changes nothing about a drop where nothing grew', () => {
    seedApp({
      t: widget('t', 'Text', { top: 0, left: 0, width: 20 }),
      x: widget('x', 'Button', { top: 60, left: 0, width: 10 }),
      w: widget('w', 'Button', { top: 400, left: 30, width: 10 }),
    });
    const plan = planGridDrop(s(), { id: 'w', parent: null, left: 0, width: 10, visibleTop: 130 });
    expect(plan).toEqual({ top: 130, height: 40, renderedTop: 130, keepInPlace: {} });
  });

  it('[DynamicHeight-DROP-007] leaves a drop into a FlexContainer to its own rules', () => {
    page({ [FLEX]: widget(FLEX, 'FlexContainer', { top: 200, left: 0, width: 20, height: 100 }) });
    expect(planGridDrop(s(), { id: 'w', parent: FLEX, left: 0, width: 10, visibleTop: 0 })).toBeNull();
  });
});

describe('dynamic height: where the drag preview shows a widget', () => {
  // t (columns 0–19) is saved at 0–40 and grows to 0–90.
  beforeEach(() => {
    seedApp({
      t: widget('t', 'Text', { top: 0, left: 0, width: 20, properties: DH }),
      w: widget('w', 'Button', { top: 400, left: 30, width: 10 }),
      [FLEX]: widget(FLEX, 'FlexContainer', { top: 200, left: 0, width: 20, height: 100 }),
    });
    pass([{ id: 't', height: 90 }]);
  });

  it('[DynamicHeight-LAND-001] shows it where it is dragged, wherever a drop can keep it', () => {
    expect(landingTopFor(s(), { id: 'w', parent: null, left: 10, width: 10, visibleTop: 110 })).toBe(110);
    expect(landingTopFor(s(), { id: 'w', parent: null, left: 10, width: 10, visibleTop: 60 })).toBe(60);
  });

  it('[DynamicHeight-LAND-002] shows it at the first spot that works over a grown widget’s top band (D5)', () => {
    expect(landingTopFor(s(), { id: 'w', parent: null, left: 10, width: 10, visibleTop: 20 })).toBe(50);
  });

  it('[DynamicHeight-LAND-003] leaves a FlexContainer to its own rules', () => {
    expect(landingTopFor(s(), { id: 'w', parent: FLEX, left: 0, width: 10, visibleTop: 0 })).toBeNull();
  });
});

describe('dynamic height: a widget resized by its edge (D3, D4)', () => {
  // t (columns 0–19) is saved at 0–40 and has grown to 0–90; x sits 20 px under it, pushed to 110.
  beforeEach(() => {
    seedApp({
      t: widget('t', 'Text', { top: 0, left: 0, width: 20, properties: DH }),
      x: widget('x', 'Button', { top: 60, left: 0, width: 10 }),
    });
    pass([{ id: 't', height: 90 }]);
  });

  // Saves a resize as Grid does, then draws the whole page again.
  const resize = (plan) => {
    s().setComponentLayout({ t: { top: plan.top, left: 0, width: 20, height: plan.height } }, null, 'canvas', {
      saveAfterAction: false,
      keepInPlace: plan.keepInPlace,
    });
    flushDynamicHeight(useStore.getState, { fullModules: ['canvas'] });
  };

  it('[DynamicHeight-RESIZE-001] saves the dragged height as the minimum, and keeps what is below where it is', () => {
    // The bottom edge dragged up to 60: the content still needs 90, so the box stays 90.
    const plan = planGridResize(s(), { id: 't', left: 0, width: 20, visibleTop: 0, height: 60 });
    expect(plan).toMatchObject({ top: 0, height: 60 });
    resize(plan);
    expect(s().temporaryLayouts.t?.height ?? saved('t').height).toBe(90);
    expect(drawnTop('x')).toBe(110);
  });

  it('[DynamicHeight-RESIZE-002] lets a box dragged taller than its content cover what is below, which stays put', () => {
    // The bottom edge dragged down to 300: x stays at 110, under the box (decision D4).
    const plan = planGridResize(s(), { id: 't', left: 0, width: 20, visibleTop: 0, height: 300 });
    expect(plan.keepInPlace).toEqual({ x: 110 });
    resize(plan);
    // The Text draws at its new 300 px minimum, and the browser reports it.
    pass([{ id: 't', height: 300 }]);
    expect(drawnTop('x')).toBe(110);
  });

  it('[DynamicHeight-RESIZE-003] saves the top that draws where the top edge was dragged to', () => {
    // t sits under a grown widget g in its columns, pushed by 50: saved at 60, drawn at 110. Its top edge is dragged
    // up by 20, to 90.
    seedApp({
      g: widget('g', 'Text', { top: 0, left: 0, width: 20, properties: DH }),
      t: widget('t', 'Text', { top: 60, left: 0, width: 20, properties: DH }),
    });
    pass([{ id: 'g', height: 90 }]);
    const plan = planGridResize(s(), { id: 't', left: 0, width: 20, visibleTop: 90, height: 60 });
    expect(plan).toMatchObject({ top: 40, height: 60 });
  });
});

describe('dynamic height: an arrow-key nudge is a one-row drag', () => {
  // t (columns 0–19) is saved at 0–40 and has grown to 0–90; x sits 20 px under it, pushed to 110.
  beforeEach(() => {
    seedApp({
      t: widget('t', 'Text', { top: 0, left: 0, width: 20, properties: DH }),
      x: widget('x', 'Button', { top: 60, left: 0, width: 10 }),
    });
    pass([{ id: 't', height: 90 }]);
  });
  const nudge = (id, key) => {
    s().setSelectedComponents([id]);
    s().moveComponentPosition(key);
    flushDynamicHeight(useStore.getState, { fullModules: ['canvas'] });
  };

  it('[DynamicHeight-NUDGE-001] moves a grown widget one row where it is drawn, at its grown height, leaving the rest (D2, D4)', () => {
    nudge('t', 'ArrowDown');
    expect(saved('t')).toMatchObject({ top: 10, height: 90 });
    expect(drawnTop('t')).toBe(10);
    // x stays where it is drawn, now 10 px under t.
    expect(drawnTop('x')).toBe(110);
  });

  it('[DynamicHeight-NUDGE-002] moves a widget under a grown one one row where it is drawn', () => {
    nudge('x', 'ArrowUp');
    expect(drawnTop('x')).toBe(100);
    nudge('x', 'ArrowRight');
    expect(saved('x').left).toBe(1);
    expect(drawnTop('x')).toBe(100);
  });
});

describe('dynamic height: a group dragged or nudged together (C9)', () => {
  // t (columns 0–19) is saved at 0–40 and grows to 0–90; x (columns 0–9) and y (columns 10–19) sit 20 px under it,
  // pushed to 110; v and w are far away.
  beforeEach(() => {
    seedApp({
      t: widget('t', 'Text', { top: 0, left: 0, width: 20, properties: DH }),
      x: widget('x', 'Button', { top: 60, left: 0, width: 10 }),
      y: widget('y', 'Button', { top: 60, left: 10, width: 10 }),
      w: widget('w', 'Button', { top: 400, left: 30, width: 10 }),
      v: widget('v', 'Button', { top: 440, left: 30, width: 10 }),
    });
    pass([{ id: 't', height: 90 }]);
  });

  // Saves a group plan as Grid does, then draws the whole page again.
  const dropGroup = (plan, columns) => {
    const layouts = Object.fromEntries(
      Object.entries(plan.layouts).map(([id, { top, height }]) => [id, { top, height, ...columns[id] }])
    );
    s().setComponentLayout(layouts, null, 'canvas', { saveAfterAction: false, keepInPlace: plan.keepInPlace });
    flushDynamicHeight(useStore.getState, { fullModules: ['canvas'] });
  };

  it('[DynamicHeight-GROUP-001] keeps the gap it is drawn with, a grown widget saved at its grown height (D2)', () => {
    // t and x, as drawn (0 and 110), dragged right by 20 columns.
    const columns = { t: { left: 20, width: 20 }, x: { left: 20, width: 10 } };
    const plan = planGroupDrop(s(), {
      parent: null,
      widgets: [
        { id: 't', ...columns.t, visibleTop: 0 },
        { id: 'x', ...columns.x, visibleTop: 110 },
      ],
    });
    expect(plan.layouts.t).toMatchObject({ top: 0, height: 90 });
    dropGroup(plan, columns);
    expect(drawnTop('t')).toBe(0);
    expect(drawnTop('x')).toBe(110);
  });

  it('[DynamicHeight-GROUP-002] keeps every widget outside the group where it is drawn (D4)', () => {
    // y was drawn at 110 only because t grew; t and x leave for columns 20–39, lower down.
    const columns = { t: { left: 20, width: 20 }, x: { left: 20, width: 10 } };
    const plan = planGroupDrop(s(), {
      parent: null,
      widgets: [
        { id: 't', ...columns.t, visibleTop: 200 },
        { id: 'x', ...columns.x, visibleTop: 310 },
      ],
    });
    expect(plan.keepInPlace).toEqual({ y: 110 });
    dropGroup(plan, columns);
    expect(drawnTop('y')).toBe(110);
  });

  it('[DynamicHeight-GROUP-003] moves the whole group below a grown widget’s top band, keeping its gaps (D5)', () => {
    // w and v (40 px apart) dropped into columns 10–19 with w over t's top band, at 20: w can only land at 50, so v
    // lands 30 px lower too, at 90.
    const columns = { w: { left: 10, width: 10 }, v: { left: 10, width: 10 } };
    const plan = planGroupDrop(s(), {
      parent: null,
      widgets: [
        { id: 'w', ...columns.w, visibleTop: 20 },
        { id: 'v', ...columns.v, visibleTop: 60 },
      ],
    });
    expect(plan.layouts.w.renderedTop).toBe(50);
    expect(plan.layouts.v.renderedTop).toBe(90);
  });

  it('[DynamicHeight-GROUP-005] lands a widget under another of the group where it is drawn, when that one is pushed', () => {
    // a (columns 10–29) sits under t, pushed from 60 to 110; b (columns 20–29, clear of t) sits 20 px under a, so a
    // pushes it from 120 to 170. Both dragged down one row.
    seedApp({
      t: widget('t', 'Text', { top: 0, left: 0, width: 20, properties: DH }),
      a: widget('a', 'Button', { top: 60, left: 10, width: 20 }),
      b: widget('b', 'Button', { top: 120, left: 20, width: 10 }),
    });
    pass([{ id: 't', height: 90 }]);
    const columns = { a: { left: 10, width: 20 }, b: { left: 20, width: 10 } };
    const plan = planGroupDrop(s(), {
      parent: null,
      widgets: [
        { id: 'a', ...columns.a, visibleTop: 120 },
        { id: 'b', ...columns.b, visibleTop: 180 },
      ],
    });
    dropGroup(plan, columns);
    expect(drawnTop('a')).toBe(120);
    expect(drawnTop('b')).toBe(180);
  });

  it('[DynamicHeight-GROUP-004] nudges a multi-selection one row from where each is drawn, a grown widget at its grown height', () => {
    s().setSelectedComponents(['t', 'x']);
    s().moveComponentPosition('ArrowDown');
    flushDynamicHeight(useStore.getState, { fullModules: ['canvas'] });
    expect(saved('t')).toMatchObject({ top: 10, height: 90 });
    expect(drawnTop('t')).toBe(10);
    expect(drawnTop('x')).toBe(120);
    // y, left behind, stays where it is drawn.
    expect(drawnTop('y')).toBe(110);
  });
});

describe('dynamic height: a group resized together (C9b)', () => {
  // t (columns 0–19) is saved at 0–40 and grows to 0–90; x (columns 0–9) and y (columns 10–19) sit 20 px under it,
  // pushed to 110; w is far away.
  beforeEach(() => {
    seedApp({
      t: widget('t', 'Text', { top: 0, left: 0, width: 20, properties: DH }),
      x: widget('x', 'Button', { top: 60, left: 0, width: 10 }),
      y: widget('y', 'Button', { top: 60, left: 10, width: 10 }),
      w: widget('w', 'Button', { top: 400, left: 30, width: 10 }),
    });
    pass([{ id: 't', height: 90 }]);
  });

  it('[DynamicHeight-RGROUP-001] saves each at the top that draws it where it is, under a grown widget', () => {
    // x and y, drawn at 110, resized by their bottom edges: their tops stay where they are drawn.
    const plan = planGroupResize(s(), {
      widgets: [
        { id: 'x', left: 0, width: 10, visibleTop: 110, height: 60 },
        { id: 'y', left: 10, width: 10, visibleTop: 110, height: 60 },
      ],
    });
    expect(plan.layouts.x).toMatchObject({ top: 60, height: 60 });
    expect(plan.layouts.y).toMatchObject({ top: 60, height: 60 });
  });

  it('[DynamicHeight-RGROUP-002] saves the top that draws where a top edge was dragged to', () => {
    // x and y's top edges dragged up by 10, to 100.
    const plan = planGroupResize(s(), {
      widgets: [
        { id: 'x', left: 0, width: 10, visibleTop: 100, height: 50 },
        { id: 'y', left: 10, width: 10, visibleTop: 100, height: 50 },
      ],
    });
    expect(plan.layouts.x.top).toBe(50);
    expect(plan.layouts.y.top).toBe(50);
  });

  it('[DynamicHeight-RGROUP-003] keeps a grown widget’s minimum when only its width changes (D3)', () => {
    // t and w made wider: no height given, t keeps its saved 40 and is still drawn at its content.
    const plan = planGroupResize(s(), {
      widgets: [
        { id: 't', left: 0, width: 24, visibleTop: 0 },
        { id: 'w', left: 30, width: 12, visibleTop: 400 },
      ],
    });
    expect(plan.layouts.t).toMatchObject({ top: 0, height: 40 });
  });

  it('[DynamicHeight-RGROUP-004] keeps every widget outside the group where it is drawn (D4)', () => {
    // t's bottom edge dragged down to 300 with w in the group: x and y stay at 110, under the box.
    const plan = planGroupResize(s(), {
      widgets: [
        { id: 't', left: 0, width: 20, visibleTop: 0, height: 300 },
        { id: 'w', left: 30, width: 10, visibleTop: 400, height: 60 },
      ],
    });
    expect(plan.keepInPlace).toEqual({ x: 110, y: 110 });
  });
});

describe('dynamic height: deleting a grown widget (C10, D4)', () => {
  // t (columns 0–19) is saved at 0–40 and grows to 0–90; x (columns 0–9) and y (columns 10–19) sit 20 px under it,
  // pushed to 110; w is far away.
  beforeEach(() => {
    seedApp({
      t: widget('t', 'Text', { top: 0, left: 0, width: 20, properties: DH }),
      x: widget('x', 'Button', { top: 60, left: 0, width: 10 }),
      y: widget('y', 'Button', { top: 60, left: 10, width: 10 }),
      w: widget('w', 'Button', { top: 400, left: 30, width: 10 }),
    });
    pass([{ id: 't', height: 90 }]);
  });
  const remove = (ids, options = { saveAfterAction: false }) => {
    s().deleteComponents(ids, 'canvas', options);
    flushDynamicHeight(useStore.getState, { fullModules: ['canvas'] });
  };

  it('[DynamicHeight-DEL-001] keeps the widgets it was pushing where they are drawn', () => {
    remove(['t']);
    expect(saved('x').top).toBe(110);
    expect(drawnTop('x')).toBe(110);
    expect(drawnTop('y')).toBe(110);
    expect(saved('w').top).toBe(400);
  });

  it('[DynamicHeight-DEL-002] puts everything back with one undo, with no gap (F5)', () => {
    remove(['t']);
    s().handleUndo();
    flushDynamicHeight(useStore.getState, { fullModules: ['canvas'] });
    pass([{ id: 't', height: 90 }]);
    expect(saved('x').top).toBe(60);
    expect(drawnTop('x')).toBe(110);
  });

  it('[DynamicHeight-DEL-003] sends the delete and the widgets kept in place in one request', () => {
    const saveComponentChanges = jest.fn(() => Promise.resolve());
    useStore.setState({ saveComponentChanges });
    remove(['t'], {});
    expect(saveComponentChanges).toHaveBeenCalledTimes(1);
    const [diff, type] = saveComponentChanges.mock.calls[0];
    expect(type).toBe('components/batch');
    expect(diff.delete.diff).toEqual(['t']);
    expect(diff.layout.diff).toEqual({
      x: { layouts: { desktop: { top: 110 } } },
      y: { layouts: { desktop: { top: 110 } } },
    });
  });

  it('[DynamicHeight-DEL-004] deletes as before where nothing grew', () => {
    remove(['w']);
    expect(saved('x').top).toBe(60);
    const saveComponentChanges = jest.fn(() => Promise.resolve());
    useStore.setState({ saveComponentChanges });
    remove(['y'], {});
    expect(saveComponentChanges.mock.calls[0].slice(0, 3)).toEqual([['y'], 'components', 'delete']);
  });
});

describe('setComponentLayout: widgets kept in place by a drop', () => {
  beforeEach(() => {
    seedApp({
      t: widget('t', 'Text', { top: 0, left: 0, width: 20 }),
      x: widget('x', 'Button', { top: 60, left: 0, width: 10 }),
    });
  });

  it('[DynamicHeight-DROP-008] saves them in the same step as the move, so one undo puts both back', () => {
    s().setComponentLayout({ t: { top: 0, left: 20, width: 20, height: 90 } }, null, 'canvas', {
      saveAfterAction: false,
      keepInPlace: { x: 110 },
    });
    expect(saved('x').top).toBe(110);
    s().handleUndo();
    expect(saved('t')).toMatchObject({ left: 0, height: 40 });
    expect(saved('x').top).toBe(60);
  });

  it('[DynamicHeight-DROP-009] sends them to the server with the move, in one request', () => {
    const saveComponentChanges = jest.fn();
    useStore.setState({ saveComponentChanges });
    s().setComponentLayout({ t: { top: 0, left: 20, width: 20, height: 90 } }, null, 'canvas', {
      keepInPlace: { x: 110 },
    });
    expect(saveComponentChanges).toHaveBeenCalledTimes(1);
    expect(saveComponentChanges.mock.calls[0][0]).toEqual({
      t: { layouts: { desktop: { top: 0, left: 20, width: 20, height: 90 } } },
      x: { layouts: { desktop: { top: 110 } } },
    });
  });

  it('[DynamicHeight-DROP-010] marks every layout it writes as just positioned, in the store only', () => {
    const before = Date.now();
    s().setComponentLayout({ t: { top: 0, left: 20, width: 20, height: 90 } }, null, 'canvas', {
      saveAfterAction: false,
      keepInPlace: { x: 110 },
    });
    // The server stamps its own updatedAt on save; the store's copy orders widgets saved at one spot until then.
    expect(new Date(saved('t').updatedAt).getTime()).toBeGreaterThanOrEqual(before);
    expect(new Date(saved('x').updatedAt).getTime()).toBeGreaterThanOrEqual(before);
  });
});
