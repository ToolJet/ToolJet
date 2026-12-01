/**
 * Containers in the editor (dynamic height revamp C11, decision D8): a child that grows grows its container in edit
 * mode as it does in the released app, and the widgets below the container move. Switching a Tab or opening an
 * Accordion moves what is below, as the viewer does.
 *
 * The same pages as engineContainers.spec.js and engineRows.spec.js, on the real composed store in edit mode.
 */
import useStore from '@/AppBuilder/_stores/store';
import { seedApp, binding } from '@/test/app-builder';
import { flushDynamicHeight } from '../../engine';
import { uuid, widget } from './dynamicHeightPage';

const s = () => useStore.getState();
const pass = (options) => flushDynamicHeight(useStore.getState, options);
const temps = () => s().temporaryLayouts;

const DH = { dynamicHeight: binding('{{true}}') };
const NO_HEADER = { showHeader: binding('{{false}}') };

const BOX = uuid(1);
const TABS = uuid(2);
const ACCORDION = uuid(3);
const MODAL = uuid(4);
const FORM = uuid(5);
const FLEX = uuid(6);
const LIST = uuid(7);
const ROOT = uuid(51);

// Seeds a page and opens it in the editor.
const editing = (page) => {
  seedApp(page);
  s().setCurrentMode('edit', 'canvas');
};

// `after` sits 20 px under the container wherever it is drawn.
const expectAfterUnder = (containerId) => {
  const box = temps()[containerId];
  expect(temps().after.top).toBe(box.top + box.height + 20);
};

describe('dynamic height in the editor: containers grow with their content (C11)', () => {
  it('[DynamicHeight-EDITOR-010] grows a Container with its child, and moves what is below it', () => {
    editing({
      [BOX]: widget(BOX, 'Container', { top: 0, height: 100, properties: DH }),
      inBox: widget('inBox', 'Text', { parent: BOX, top: 0, properties: DH }),
      after: widget('after', 'Text', { top: 120 }),
    });
    pass({ changes: [{ id: 'inBox', height: 300 }] });
    expect(temps()[BOX].height).toBeGreaterThan(300);
    expectAfterUnder(BOX);
  });

  it('[DynamicHeight-EDITOR-011] grows a Tabs from the tab it shows, and again when another tab is shown (D8)', () => {
    editing({
      [TABS]: widget(TABS, 'Tabs', { top: 0, height: 200, properties: { ...DH, defaultTab: binding('t1') } }),
      onFirst: widget('onFirst', 'Text', { parent: `${TABS}-t1`, top: 0, properties: DH }),
      onSecond: widget('onSecond', 'Text', { parent: `${TABS}-t2`, top: 0, properties: DH }),
      after: widget('after', 'Text', { top: 220 }),
    });
    pass({ changes: [{ id: 'onFirst', height: 300 }] });
    expect(temps()[TABS]).toEqual({ top: 0, height: 390 });
    expect(temps().after).toEqual({ top: 410, height: 40 });

    pass({ changes: [{ id: 'onSecond', height: 500 }] });
    s().setExposedValue(TABS, 'currentTab', 't2');
    pass({ changes: [{ id: TABS }] });
    expect(temps()[TABS]).toEqual({ top: 0, height: 590 });
    expectAfterUnder(TABS);
  });

  it('[DynamicHeight-EDITOR-012] grows an open Accordion with its content, and draws it closed as its header (D8)', () => {
    editing({
      [ACCORDION]: widget(ACCORDION, 'Accordion', {
        top: 0,
        height: 200,
        properties: { ...DH, showHeader: binding('{{true}}'), headerHeight: binding('{{40}}') },
      }),
      inAccordion: widget('inAccordion', 'Text', { parent: ACCORDION, top: 0, properties: DH }),
      after: widget('after', 'Text', { top: 220 }),
    });
    s().setExposedValue(ACCORDION, 'isExpanded', true);
    pass({ changes: [{ id: 'inAccordion', height: 300 }] });
    expect(temps()[ACCORDION].height).toBeGreaterThan(300);
    expectAfterUnder(ACCORDION);

    s().setExposedValue(ACCORDION, 'isExpanded', false);
    pass({ changes: [{ id: ACCORDION }] });
    expect(temps()[ACCORDION]).toEqual({ top: 0, height: 60 });
    expect(temps().after).toEqual({ top: 80, height: 40 });
  });

  it('[DynamicHeight-EDITOR-013] grows a List view’s row 0, the list, and moves what is below it', () => {
    editing({
      [LIST]: widget(LIST, 'Listview', {
        top: 0,
        height: 318,
        properties: {
          ...DH,
          dataSourceSelector: binding('rawJson'),
          data: binding('{{[{"n":0},{"n":1},{"n":2}]}}'),
          rowHeight: binding('{{100}}'),
          showBorder: binding('{{false}}'),
        },
      }),
      rowText: widget('rowText', 'Text', { parent: LIST, top: 0, properties: DH }),
      rowBelow: widget('rowBelow', 'Text', { parent: LIST, top: 60 }),
      after: widget('after', 'Text', { top: 338 }),
    });
    pass({ changes: [{ id: 'rowText', contextIndices: [0], height: 200 }] });
    // 260 + 100 + 100 + 18 = 478, in whole grid rows (D9).
    expect(temps()[`${LIST}-0`]).toEqual({ height: 260 });
    expect(temps()[LIST]).toEqual({ top: 0, height: 480 });
    expect(temps().after).toEqual({ top: 500, height: 40 });
  });

  it('[DynamicHeight-EDITOR-014] sizes an open Modal’s body from its content, and leaves the canvas alone', () => {
    editing({
      [MODAL]: widget(MODAL, 'ModalV2', {
        top: 0,
        properties: { ...DH, ...NO_HEADER, showFooter: binding('{{false}}') },
      }),
      inBody: widget('inBody', 'Text', { parent: MODAL, top: 0, properties: DH }),
      after: widget('after', 'Text', { top: 60 }),
    });
    pass({ changes: [{ id: 'inBody', height: 300 }] });
    expect(temps()).toEqual({ inBody: { top: 0, height: 300 }, [`${MODAL}-body`]: { height: 318 } });
  });

  it('[DynamicHeight-EDITOR-015] grows a Form generated from a JSON schema, and moves what is below it', () => {
    editing({
      [FORM]: widget(FORM, 'Form', {
        top: 0,
        height: 300,
        properties: { ...DH, generateFormFrom: binding('jsonSchema') },
      }),
      after: widget('after', 'Text', { top: 320 }),
    });
    pass({ changes: [{ id: FORM, height: 450 }] });
    expect(temps()).toEqual({ [FORM]: { top: 0, height: 450 }, after: { top: 470, height: 40 } });
  });

  it('[DynamicHeight-EDITOR-016] grows a FlexContainer by flex rules, and moves what is below it', () => {
    editing({
      [FLEX]: widget(FLEX, 'FlexContainer', {
        top: 0,
        height: 60,
        properties: {
          ...DH,
          layoutVersion: binding('2'),
          padding: binding('12'),
          gap: binding('8'),
          direction: binding('column'),
        },
      }),
      first: widget('first', 'Text', { parent: FLEX, top: 0, properties: DH }),
      second: widget('second', 'Text', { parent: FLEX, top: 0 }),
      after: widget('after', 'Text', { top: 80 }),
    });
    pass({ changes: [{ id: 'first', height: 100 }] });
    expect(temps()).toEqual({
      first: { height: 100 },
      [FLEX]: { top: 0, height: 180 },
      after: { top: 200, height: 40 },
    });
  });

  it('[DynamicHeight-EDITOR-017] grows the module root in the module editor', () => {
    editing({
      [ROOT]: widget(ROOT, 'ModuleContainer', { top: 30, height: 200, properties: DH }),
      inModule: widget('inModule', 'Text', { parent: ROOT, top: 0, properties: DH }),
    });
    pass({ changes: [{ id: 'inModule', height: 300 }] });
    expect(temps()[ROOT]).toEqual({ top: 30, height: 310 });
  });
});
