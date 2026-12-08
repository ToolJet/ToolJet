import {
  collapsedAccordionHeight,
  containerChrome,
  getContentSlotId,
  listviewFallbackRowHeight,
  listviewHeight,
  listviewRowCount,
  listviewRowHeight,
  resolveContainerHeight,
  ui2RowHeight,
} from '../containerHeight';
import { heightContractOf } from '../contracts';

// The content a container would measure, as the engine hands it over. Each getter records that it was asked, so a
// spec can show that content which does not decide the height is never measured.
const contentOf = ({
  gridBottom = 0,
  rowHeights = [],
  fallbackRowHeight = 0,
  flexHeight = 0,
  jsonSchemaHeight = 0,
}) => {
  const asked = [];
  const ask = (name, value) => () => {
    asked.push(name);
    return value;
  };
  return {
    asked,
    content: {
      gridBottom: ask('gridBottom', gridBottom),
      rows: ask('rows', { rowHeights, fallbackRowHeight }),
      flexHeight: ask('flexHeight', flexHeight),
      jsonSchemaHeight: ask('jsonSchemaHeight', jsonSchemaHeight),
    },
  };
};

const heightOf = ({ componentType, properties = {}, savedHeight = 300, content = {}, ...state }) =>
  resolveContainerHeight({ componentType, properties, savedHeight, content: contentOf(content).content, ...state });

describe('dynamic height: the canvas a container lays its content on', () => {
  const slotOf = (componentType, properties = {}, currentTab) =>
    getContentSlotId({ componentId: 'box', contract: heightContractOf(componentType), properties, currentTab });

  it('[DynamicHeight-SLOT-001] is its own canvas for every container but Tabs', () => {
    for (const type of ['Container', 'Form', 'Accordion', 'ModalV2', 'ModuleContainer']) {
      expect(slotOf(type)).toBe('box');
    }
  });

  it('[DynamicHeight-SLOT-002] is the active tab for Tabs and the UI 2.0 Tabs', () => {
    expect(slotOf('Tabs', { defaultTab: 't1' }, 't2')).toBe('box-t2');
    expect(slotOf('ShadTabs', {}, 't3')).toBe('box-t3');
  });

  it('[DynamicHeight-SLOT-003] falls back to the default tab, then the first visible tab, before a tab is picked', () => {
    const tabItems = [
      { id: 't1', visible: false },
      { id: 't2', visible: true },
    ];
    expect(slotOf('Tabs', { defaultTab: 't1', tabItems })).toBe('box-t1');
    expect(slotOf('Tabs', { tabItems })).toBe('box-t2');
    // Every tab hidden: the first one. Older Tabs keep the list under `tabs`.
    expect(slotOf('Tabs', { tabs: [{ id: 'a', visible: false }] })).toBe('box-a');
    // Tab ids can be numbers, 0 included.
    expect(slotOf('Tabs', {}, 0)).toBe('box-0');
  });

  it('[DynamicHeight-SLOT-005] uses the default tab while the Tabs reports no tab yet', () => {
    // Until a Tabs mounts, its exposed currentTab is the registered default '' (tabs.js exposedVariables).
    expect(slotOf('Tabs', { defaultTab: 't1' }, '')).toBe('box-t1');
    expect(slotOf('Tabs', { tabItems: [{ id: 't2' }] }, null)).toBe('box-t2');
  });

  it('[DynamicHeight-SLOT-004] is the Tabs canvas itself when it has no tabs', () => {
    expect(slotOf('Tabs', {})).toBe('box');
  });
});

describe('dynamic height: container height', () => {
  it('[DynamicHeight-CONTAINER-001] fits its content plus its chrome', () => {
    // 400 of content plus a Container's 20px of chrome.
    expect(heightOf({ componentType: 'Container', content: { gridBottom: 400 } })).toBe(420);
    expect(heightOf({ componentType: 'Tabs', content: { gridBottom: 400 } })).toBe(482);
  });

  it('[DynamicHeight-CONTAINER-002] never goes below the height it was drawn at', () => {
    expect(heightOf({ componentType: 'Container', savedHeight: 300, content: { gridBottom: 100 } })).toBe(300);
  });

  it('[DynamicHeight-CONTAINER-003] keeps its drawn height with Dynamic height off, without measuring its content', () => {
    const { content, asked } = contentOf({ gridBottom: 900 });
    const height = resolveContainerHeight({
      componentType: 'Container',
      properties: { dynamicHeight: false },
      savedHeight: 300,
      content,
    });
    expect(height).toBe(300);
    expect(asked).toEqual([]);
  });

  it('[DynamicHeight-CONTAINER-004] keeps its drawn height while hidden, without measuring its content', () => {
    const { content, asked } = contentOf({ gridBottom: 900 });
    expect(resolveContainerHeight({ componentType: 'Form', savedHeight: 300, visible: false, content })).toBe(300);
    expect(asked).toEqual([]);
  });

  it('[DynamicHeight-CONTAINER-005] still sizes a modal whose trigger is hidden, since it can be opened from code', () => {
    // A modal's Visibility is its trigger button's; its 18px of body chrome is added to the content.
    expect(heightOf({ componentType: 'ModalV2', visible: false, content: { gridBottom: 400 } })).toBe(418);
  });

  it('[DynamicHeight-CONTAINER-006] draws a closed Accordion as its header, Dynamic height on or off', () => {
    const header = { showHeader: true, headerHeight: 40 };
    for (const dynamicHeight of [true, false]) {
      const properties = { ...header, dynamicHeight };
      expect(heightOf({ componentType: 'Accordion', properties, isExpanded: false })).toBe(52);
    }
    // Hidden and closed, it takes no space.
    expect(heightOf({ componentType: 'Accordion', properties: header, isExpanded: false, visible: false })).toBe(0);
  });

  it('[DynamicHeight-CONTAINER-007] keeps an open Accordion at its drawn height with Dynamic height off', () => {
    const height = heightOf({
      componentType: 'Accordion',
      properties: { dynamicHeight: false },
      isExpanded: true,
      content: { gridBottom: 900 },
    });
    expect(height).toBe(300);
    // Open with Dynamic height on: it fits its content.
    expect(
      heightOf({ componentType: 'Accordion', properties: { dynamicHeight: true }, content: { gridBottom: 400 } })
    ).toBe(420);
  });

  it('[DynamicHeight-CONTAINER-008] fits a module root to its content both ways when the module has Dynamic height', () => {
    // 6px of module chrome; no floor at the drawn 300.
    const root = (dynamicHeight) =>
      heightOf({ componentType: 'ModuleContainer', properties: { dynamicHeight }, content: { gridBottom: 100 } });
    expect(root(true)).toBe(106);
    expect(root(undefined)).toBe(300);
  });

  it('[DynamicHeight-CONTAINER-009] sizes a Form generated from a JSON schema by the schema as drawn', () => {
    const { content, asked } = contentOf({ gridBottom: 900, jsonSchemaHeight: 450 });
    const height = resolveContainerHeight({
      componentType: 'Form',
      properties: { showHeader: true, headerHeight: 60 },
      savedHeight: 300,
      jsonSchemaForm: true,
      content,
    });
    expect(height).toBe(450);
    expect(asked).toEqual(['jsonSchemaHeight']);
  });

  it('[DynamicHeight-CONTAINER-010] stacks a List view by its rows, never below its drawn height', () => {
    // rows 150 + 90 + 320 and 18px of chrome
    const rows = { rowHeights: [150, 90, 320], fallbackRowHeight: 0 };
    expect(heightOf({ componentType: 'Listview', savedHeight: 300, content: rows })).toBe(578);
    expect(
      heightOf({ componentType: 'Listview', savedHeight: 300, content: { rowHeights: [40], fallbackRowHeight: 0 } })
    ).toBe(300);
  });

  it('[DynamicHeight-CONTAINER-011] lets a List view inside an outer row go below its drawn height', () => {
    const rows = { rowHeights: [40], fallbackRowHeight: 0 };
    expect(heightOf({ componentType: 'Listview', savedHeight: 300, isNestedInRow: true, content: rows })).toBe(58);
  });

  it('[DynamicHeight-CONTAINER-012] keeps a List view at its drawn height with Dynamic height off', () => {
    const rows = { rowHeights: [150, 90, 320], fallbackRowHeight: 0 };
    expect(
      heightOf({ componentType: 'Listview', properties: { dynamicHeight: false }, savedHeight: 300, content: rows })
    ).toBe(300);
  });

  it('[DynamicHeight-CONTAINER-013] sizes a hidden List view from its rows', () => {
    // The List view is sized before visibility is checked, unlike the grid containers.
    const rows = { rowHeights: [150, 90, 320], fallbackRowHeight: 0 };
    expect(heightOf({ componentType: 'Listview', savedHeight: 300, visible: false, content: rows })).toBe(578);
  });

  it('[DynamicHeight-CONTAINER-014] takes a FlexContainer at the height its flex layout gives', () => {
    // resolveFlexContainerHeight applies its own chrome and floor.
    expect(heightOf({ componentType: 'FlexContainer', content: { flexHeight: 120 } })).toBe(120);
  });

  it('[DynamicHeight-CONTAINER-015] never holds a FlexContainer card or row at its drawn height', () => {
    // A card or a UI 2.0 row always fits its content (dynamicHeightPolicy.heightHeldInView).
    const card = { dynamicHeight: false, cardStyle: 'shadcnCard', layoutVersion: '2' };
    expect(heightOf({ componentType: 'FlexContainer', properties: card, content: { flexHeight: 120 } })).toBe(120);
    const column = { dynamicHeight: false, direction: 'column', layoutVersion: '2' };
    expect(heightOf({ componentType: 'FlexContainer', properties: column, content: { flexHeight: 120 } })).toBe(300);
  });

  it('[DynamicHeight-CONTAINER-016] measures only the content its kind lays out', () => {
    const measured = (componentType, properties = {}) => {
      const { content, asked } = contentOf({});
      resolveContainerHeight({ componentType, properties, savedHeight: 0, content });
      return asked;
    };
    expect(measured('Container')).toEqual(['gridBottom']);
    expect(measured('Listview')).toEqual(['rows']);
    expect(measured('FlexContainer')).toEqual(['flexHeight']);
  });

  it('[DynamicHeight-CONTAINER-017] keeps the drawn height of a widget that is not a container', () => {
    expect(heightOf({ componentType: 'Text', content: { gridBottom: 900 } })).toBe(300);
  });
});

// The chrome is the space a container draws around its content (padding, borders, header, tab strip...): its
// height is its content plus this. Values match what the canvas draws.
describe('dynamic height: container chrome', () => {
  it('[DynamicHeight-CHROME-001] gives a Container and an Accordion 20px around their content', () => {
    // 2px box padding, 1px canvas border and 7px canvas padding, top and bottom.
    expect(containerChrome('Container', {})).toBe(20);
    expect(containerChrome('Accordion', {})).toBe(20);
  });

  it('[DynamicHeight-CHROME-002] adds a shown header, with the 11px under it', () => {
    expect(containerChrome('Container', { showHeader: true, headerHeight: 60 })).toBe(91);
    expect(containerChrome('Accordion', { showHeader: true, headerHeight: 40 })).toBe(71);
    expect(containerChrome('Container', { showHeader: false, headerHeight: 60 })).toBe(20);
  });

  it('[DynamicHeight-CHROME-003] reads a header height given as text as a number', () => {
    expect(containerChrome('Container', { showHeader: true, headerHeight: '60' })).toBe(91);
    expect(containerChrome('Container', { showHeader: true, headerHeight: 'tall' })).toBe(20);
  });

  it('[DynamicHeight-CHROME-004] gives a Form its body gutter plus a shown header and footer', () => {
    expect(containerChrome('Form', {})).toBe(20);
    // header 60 + 10, footer 50 + 14
    expect(containerChrome('Form', { showHeader: true, headerHeight: 60, showFooter: true, footerHeight: 50 })).toBe(
      154
    );
  });

  it('[DynamicHeight-CHROME-006] gives Tabs its tab strip and pane padding', () => {
    // 8px pane padding top and bottom, 16px canvas allowance, 50px tab strip.
    expect(containerChrome('Tabs', {})).toBe(82);
    expect(containerChrome('Tabs', { hideTabs: true })).toBe(32);
  });

  it('[DynamicHeight-CHROME-007] adds the UI 2.0 Tabs frame, and its Back/Next bar in steps mode', () => {
    expect(containerChrome('ShadTabs', {})).toBe(84);
    expect(containerChrome('ShadTabs', { variant: 'steps' })).toBe(140);
    expect(containerChrome('ShadTabs', { variant: 'steps', showStepNav: false })).toBe(84);
  });

  it('[DynamicHeight-CHROME-008] gives a modal body its padding, plus 12px per shown header and footer', () => {
    for (const type of ['ModalV2', 'ShadDialog']) {
      expect(containerChrome(type, {})).toBe(18);
      expect(containerChrome(type, { showHeader: true, showFooter: true })).toBe(42);
    }
  });

  it('[DynamicHeight-CHROME-009] gives a module root its box padding', () => {
    expect(containerChrome('ModuleContainer', {})).toBe(6);
  });

  it('[DynamicHeight-CHROME-011] adds nothing for any other widget', () => {
    for (const type of ['Listview', 'FlexContainer', 'Text', undefined]) expect(containerChrome(type, {})).toBe(0);
    expect(containerChrome('Container')).toBe(20); // no properties resolved yet
  });

  it('[DynamicHeight-CHROME-012] draws a closed Accordion as its header alone', () => {
    // The header plus 12px: canvas padding, border and the header's own bottom border.
    expect(collapsedAccordionHeight({ showHeader: true, headerHeight: 40 })).toBe(52);
    expect(collapsedAccordionHeight({ showHeader: false, headerHeight: 40 })).toBe(0);
    expect(collapsedAccordionHeight({})).toBe(0);
  });
});

const ROWS = [{ n: 1 }, { n: 2 }, { n: 3 }];

describe('dynamic height: List view', () => {
  describe('rows a page shows', () => {
    it('[DynamicHeight-LIST-001] counts every row of its data without pagination', () => {
      expect(listviewRowCount({ dataSourceSelector: 'rawJson', data: ROWS })).toBe(3);
      // Bound data: the selector holds the resolved rows themselves.
      expect(listviewRowCount({ dataSourceSelector: ROWS })).toBe(3);
    });

    it('[DynamicHeight-LIST-002] counts at most a page of rows with pagination', () => {
      const paged = (rowsPerPage) => ({
        dataSourceSelector: 'rawJson',
        data: ROWS,
        enablePagination: true,
        rowsPerPage,
      });
      expect(listviewRowCount(paged(2))).toBe(2);
      expect(listviewRowCount(paged(5))).toBe(3);
      // An unset or unreadable page size is 10.
      const many = Array.from({ length: 25 }, (_, n) => ({ n }));
      expect(listviewRowCount({ dataSourceSelector: many, enablePagination: true, rowsPerPage: 'x' })).toBe(10);
    });

    it('[DynamicHeight-LIST-003] counts no rows when its data is not a list', () => {
      expect(listviewRowCount({ dataSourceSelector: 'rawJson', data: { n: 1 } })).toBe(0);
      expect(listviewRowCount({})).toBe(0);
      expect(listviewRowCount()).toBe(0);
    });
  });

  describe('a row', () => {
    it('[DynamicHeight-LIST-004] is as tall as its content', () => {
      expect(listviewRowHeight({ contentBottom: 90, properties: { rowHeight: 250 }, savedHeight: 400 })).toBe(90);
      expect(listviewRowHeight({ contentBottom: 310, properties: { rowHeight: 100 }, savedHeight: 400 })).toBe(310);
    });

    it('[DynamicHeight-LIST-005] takes the row height only when it has no content', () => {
      expect(listviewRowHeight({ contentBottom: 0, properties: { rowHeight: 100 }, savedHeight: 400 })).toBe(100);
      // No row height set either: the height the list was drawn at.
      expect(listviewRowHeight({ contentBottom: 0, properties: {}, savedHeight: 400 })).toBe(400);
    });

    it('[DynamicHeight-LIST-006] follows its content with Dynamic height off too', () => {
      const properties = { rowHeight: 100, dynamicHeight: false };
      expect(listviewRowHeight({ contentBottom: 310, properties, savedHeight: 400 })).toBe(310);
    });
  });

  describe('the widget', () => {
    it('[DynamicHeight-LIST-007] stacks its rows in list mode, plus 18px of outer chrome', () => {
      expect(listviewHeight({ properties: {}, rowHeights: [150, 90, 320], fallbackRowHeight: 0 })).toBe(578);
    });

    it('[DynamicHeight-LIST-008] gives a row not measured yet the fallback height', () => {
      expect(listviewHeight({ properties: {}, rowHeights: [150, undefined, 320], fallbackRowHeight: 90 })).toBe(578);
    });

    it('[DynamicHeight-LIST-009] adds a pixel per row for row borders in list mode, and the pagination bar', () => {
      const properties = { showBorder: true, enablePagination: true };
      // rows 300 + 90, 2px of borders, 61px pagination bar, 18px chrome
      expect(listviewHeight({ properties, rowHeights: [300, 90], fallbackRowHeight: 0 })).toBe(471);
    });

    it('[DynamicHeight-LIST-010] takes the tallest row of each band in grid mode, without row borders', () => {
      const properties = { mode: 'grid', columns: 2, showBorder: true };
      // bands [300, 120] and [200]
      expect(listviewHeight({ properties, rowHeights: [300, 120, 200], fallbackRowHeight: 0 })).toBe(518);
      // A missing or broken column count is one column.
      expect(
        listviewHeight({ properties: { mode: 'grid', columns: 'x' }, rowHeights: [300, 120], fallbackRowHeight: 0 })
      ).toBe(438);
    });

    it('[DynamicHeight-LIST-011] is its chrome alone with no rows', () => {
      // 61px pagination bar and 18px chrome; the fallback row height is never used.
      const properties = { enablePagination: true };
      expect(listviewHeight({ properties, rowHeights: [], fallbackRowHeight: 90 })).toBe(79);
    });
  });

  it('[DynamicHeight-LIST-012] sizes a row not measured yet like the row its components fill, else its row height', () => {
    const properties = { rowHeight: 100 };
    expect(listviewFallbackRowHeight({ templateBottom: 90, properties, savedHeight: 400 })).toBe(90);
    expect(listviewFallbackRowHeight({ templateBottom: 0, properties, savedHeight: 400 })).toBe(100);
    expect(listviewFallbackRowHeight({ templateBottom: 0, properties: {}, savedHeight: 400 })).toBe(400);
    expect(listviewFallbackRowHeight({ templateBottom: 0, properties: {} })).toBe(0);
  });
});

// A UI 2.0 List view row and Kanban card: the bottom of the components on the row plus the 8px kept under them,
// never below the Row height (72 by default) or the card height (96 by default).
const LIST = 'ShadListView';
const KANBAN = 'ShadKanban';

describe('dynamic height: one row of a UI 2.0 List view or Kanban', () => {
  it('[DynamicHeight-UI2ROW-001] fits its components plus the space kept under them', () => {
    expect(ui2RowHeight({ componentType: LIST, properties: {}, contentBottom: 160 })).toBe(168);
    expect(ui2RowHeight({ componentType: KANBAN, properties: {}, contentBottom: 160 })).toBe(168);
  });

  it('[DynamicHeight-UI2ROW-002] never goes below the Row height or card height', () => {
    expect(ui2RowHeight({ componentType: LIST, properties: {}, contentBottom: 30 })).toBe(72);
    expect(ui2RowHeight({ componentType: LIST, properties: { rowHeight: 200 }, contentBottom: 150 })).toBe(200);
    expect(ui2RowHeight({ componentType: KANBAN, properties: {}, contentBottom: 30 })).toBe(96);
    expect(ui2RowHeight({ componentType: KANBAN, properties: { cardHeight: 150 }, contentBottom: 100 })).toBe(150);
    // An empty row is the Row height.
    expect(ui2RowHeight({ componentType: LIST, properties: {}, contentBottom: 0 })).toBe(72);
  });

  it('[DynamicHeight-UI2ROW-003] keeps the Row height or card height with Dynamic height off', () => {
    expect(ui2RowHeight({ componentType: LIST, properties: { dynamicHeight: false }, contentBottom: 300 })).toBe(72);
    expect(ui2RowHeight({ componentType: KANBAN, properties: { dynamicHeight: false }, contentBottom: 300 })).toBe(96);
  });

  it('[DynamicHeight-UI2ROW-004] lets a card with a component hidden on it go below its card height, to 40 at least', () => {
    // A component shown on some cards only (from cardData) leaves the cards that hide it shorter.
    expect(ui2RowHeight({ componentType: KANBAN, properties: {}, contentBottom: 60, anyHidden: true })).toBe(68);
    expect(ui2RowHeight({ componentType: KANBAN, properties: {}, contentBottom: 0, anyHidden: true })).toBe(40);
    // Still never taller than its components need: with nothing hidden it is floored at the card height.
    expect(ui2RowHeight({ componentType: KANBAN, properties: {}, contentBottom: 60, anyHidden: false })).toBe(96);
  });
});
