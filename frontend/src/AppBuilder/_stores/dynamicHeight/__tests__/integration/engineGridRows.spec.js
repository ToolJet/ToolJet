/**
 * Whole grid rows (decision D9): a widget that sizes to its content takes the next whole 10px grid row, as if it were
 * resized by hand, so every top the engine places lands on a grid line. The widget fills the rest of its box
 * (gridRowFill.js); a height the author set (a saved height, a Row height) is kept as it is, on a line or not.
 *
 * Runs on the real composed store, seeded through `seedApp`, as engine.spec.js does.
 */
import useStore from '@/AppBuilder/_stores/store';
import { seedApp, binding } from '@/test/app-builder';
import { flushDynamicHeight } from '../../engine';
import { uuid, widget } from './dynamicHeightPage';

const s = () => useStore.getState();
const pass = (options) => flushDynamicHeight(useStore.getState, options);
const temps = () => s().temporaryLayouts;

const DH = { dynamicHeight: binding('{{true}}') };
const NO_DH = { dynamicHeight: binding('{{false}}') };

const BOX = uuid(1);
const LIST = uuid(2);

describe('dynamic height engine: whole grid rows', () => {
  it('[DynamicHeight-ROWS-001] gives a grown widget the next whole grid row, and places what is below under that row', () => {
    seedApp({
      a: widget('a', 'Text', { top: 0, properties: DH }),
      b: widget('b', 'Text', { top: 60 }),
    });
    pass({ changes: [{ id: 'a', height: 137 }] });
    expect(temps()).toEqual({ a: { top: 0, height: 140 }, b: { top: 160, height: 40 } });
  });

  it('[DynamicHeight-ROWS-002] draws a widget with Dynamic height off at its drawn height again, on a grid line or not', () => {
    // An app saved with a height off the grid: it grew while Dynamic height was on, then it was turned off.
    seedApp({
      a: widget('a', 'Text', { top: 0, height: 45, properties: NO_DH }),
      b: widget('b', 'Text', { top: 65 }),
    });
    s().setTemporaryLayouts({ a: { top: 0, height: 140 }, b: { top: 160, height: 40 } });
    pass({ changes: [{ id: 'a' }] });
    expect(temps()).toEqual({ a: { top: 0, height: 45 }, b: { top: 65, height: 40 } });
  });

  it('[DynamicHeight-ROWS-003] gives a container sized from its content the next whole grid row', () => {
    // A 40px header puts the Container's chrome off the grid: 300 + 20 + 40 of content, plus 71 of chrome, is 431.
    seedApp({
      [BOX]: widget(BOX, 'Container', {
        top: 0,
        height: 200,
        properties: { ...DH, showHeader: binding('{{true}}'), headerHeight: binding('{{40}}') },
      }),
      inner: widget('inner', 'Text', { parent: BOX, top: 0, properties: DH }),
      under: widget('under', 'Text', { parent: BOX, top: 60 }),
      after: widget('after', 'Text', { top: 220 }),
    });
    pass({ changes: [{ id: 'inner', height: 300 }] });
    expect(temps()[BOX]).toEqual({ top: 0, height: 440 });
    expect(temps().after).toEqual({ top: 460, height: 40 });
  });

  it('[DynamicHeight-ROWS-004] brings a container with Dynamic height off back to its drawn height, on a grid line or not', () => {
    seedApp({
      [BOX]: widget(BOX, 'Container', {
        top: 0,
        height: 205,
        properties: { ...NO_DH, showHeader: binding('{{false}}') },
      }),
      inner: widget('inner', 'Text', { parent: BOX, top: 0, properties: DH }),
      after: widget('after', 'Text', { top: 225 }),
    });
    s().setTemporaryLayouts({ [BOX]: { top: 0, height: 380 }, after: { top: 400, height: 40 } });
    pass({ changes: [{ id: BOX }] });
    expect(temps()[BOX]).toEqual({ top: 0, height: 205 });
    expect(temps().after).toEqual({ top: 225, height: 40 });
  });

  describe('UI 2.0 List view rows', () => {
    const rowsPage = (listProperties) => ({
      [LIST]: widget(LIST, 'ShadListView', { top: 0, height: 300, properties: listProperties }),
      grows: widget('grows', 'Text', { parent: LIST, top: 10, properties: DH }),
      under: widget('under', 'Text', { parent: LIST, top: 60 }),
    });

    it('[DynamicHeight-ROWS-005] gives a row its content decides the next whole grid row', () => {
      // Its components' bottom (160) plus the row's 8px chrome is 168.
      seedApp(rowsPage());
      pass({ changes: [{ id: 'grows', contextIndices: [1], height: 100 }] });
      expect(temps()[`${LIST}-1`]).toEqual({ height: 170 });
    });

    it('[DynamicHeight-ROWS-006] keeps a row at its Row height, on a grid line or not', () => {
      seedApp(rowsPage({ rowHeight: binding('{{305}}') }));
      pass({ changes: [{ id: 'grows', contextIndices: [0], height: 100 }] });
      expect(temps()[`${LIST}-0`]).toEqual({ height: 305 });
    });
  });
});
