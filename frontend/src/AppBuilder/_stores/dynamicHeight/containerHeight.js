import { isTruthyOrZero } from '@/_helpers/appUtils';
import {
  BOX_PADDING,
  CONTAINER_FORM_CANVAS_PADDING,
  MODAL_CANVAS_PADDING,
  SUBCONTAINER_CANVAS_BORDER_WIDTH,
  TAB_CANVAS_PADDING,
  isModalType,
  isTabsType,
} from '@/AppBuilder/AppCanvas/appCanvasConstants';
import { UI2_ROW_CHROME, heightHeldInView, ui2RowFloor } from '@/AppBuilder/_helpers/dynamicHeightPolicy';
import { heightContractOf } from './contracts';

// ─────────────────────────────────────────────────────────────────────────────
// Container chrome: the space a container draws around its content (padding,
// borders, header, tab strip...). A container that fits its content is as
// tall as its content plus its chrome.
//
// Every number here is read off what the canvas draws; when a container's
// styles change, its chrome here has to change with it.
// ─────────────────────────────────────────────────────────────────────────────

// The Tabs strip: a 49.5px tab list (Tabs.jsx:19) plus its 0.5px bottom border (Tabs.jsx:324).
const TABS_STRIP_HEIGHT = 50;
// A tab's canvas is 3.5px taller than its pane (appCanvasUtils.js:595), and a growing leaf (a Text Area with a label)
// reports a few px past its box. Without this the last widget clips.
const TABS_CANVAS_ALLOWANCE = 16;
// the UI 2.0 Tabs' 1px border, top and bottom
const UI2_TABS_FRAME = 2;
// The UI 2.0 Tabs' Back/Next bar in steps mode (ShadTabs STEP_NAV_HEIGHT).
const UI2_TABS_STEP_NAV_HEIGHT = 56;

// A modal's header and footer each draw about 10px over their set height, which the modal takes out of the body:
// 4.5px slot padding top and bottom (Header.jsx:31, Footer.jsx:28) and a 1px divider (style.scss:57, style.scss:94).
const MODAL_SLOT_ALLOWANCE = 12;
// A modal body's canvas is 1px taller than the body (appCanvasUtils.js:597); rounded up.
const MODAL_CANVAS_ALLOWANCE = 8;

// Around a Container's or Accordion's canvas: the 2px widget box padding (RenderWidget.jsx:429), a 1px border
// (Container.jsx:82, Accordion.jsx:152) and 7px canvas padding (Container.jsx:104, Accordion.jsx:173), top and bottom.
const CONTAINER_FRAME = BOX_PADDING * 2 + SUBCONTAINER_CANVAS_BORDER_WIDTH * 2 + CONTAINER_FORM_CANVAS_PADDING * 2;

// A header's or footer's height, or null when it is hidden or not a number. A height typed as text ("60") counts.
const shownHeight = (shown, height) => {
  if (!shown) return null;
  const value = Number(height);
  return Number.isFinite(value) ? value : null;
};

const containerOrAccordionChrome = ({ showHeader, headerHeight }) => {
  const header = shownHeight(showHeader, headerHeight);
  // Under the header: its 7px top and 3px bottom padding (Container.jsx:94, Accordion Header.jsx:51) and its 1px
  // divider (container.scss:3, accordion.scss:18).
  return CONTAINER_FRAME + (header === null ? 0 : header + CONTAINER_FORM_CANVAS_PADDING + 3 + 1);
};

// A Form's body is its height less the header + 10 (FormUtils.js:545), the footer + 14 (FormUtils.js:549) and
// 20px (FormUtils.js:554). Adding them back lets the body fit its content exactly.
const formChrome = ({ showHeader, headerHeight, showFooter, footerHeight }) => {
  const header = shownHeight(showHeader, headerHeight);
  const footer = shownHeight(showFooter, footerHeight);
  return 20 + (header === null ? 0 : header + 10) + (footer === null ? 0 : footer + 14);
};

const tabsChrome = (componentType, { hideTabs, variant, showStepNav }) => {
  const strip = hideTabs === true ? 0 : TABS_STRIP_HEIGHT;
  const native = TAB_CANVAS_PADDING * 2 + TABS_CANVAS_ALLOWANCE + strip;
  if (componentType !== 'ShadTabs') return native;
  const stepNav = variant === 'steps' && showStepNav !== false ? UI2_TABS_STEP_NAV_HEIGHT : 0;
  return native + UI2_TABS_FRAME + stepNav;
};

const modalBodyChrome = ({ showHeader, showFooter }) =>
  MODAL_CANVAS_PADDING * 2 +
  MODAL_CANVAS_ALLOWANCE +
  (showHeader ? MODAL_SLOT_ALLOWANCE : 0) +
  (showFooter ? MODAL_SLOT_ALLOWANCE : 0);

// The chrome a container draws around its content, in px.
export const containerChrome = (componentType, properties = {}) => {
  if (componentType === 'Container' || componentType === 'Accordion') return containerOrAccordionChrome(properties);
  if (componentType === 'Form') return formChrome(properties);
  if (isTabsType(componentType)) return tabsChrome(componentType, properties);
  if (isModalType(componentType)) return modalBodyChrome(properties);
  // The 2px widget box padding (RenderWidget.jsx:429), top and bottom, plus its canvas's 1px padding top and bottom
  // (Container.jsx:299).
  if (componentType === 'ModuleContainer') return BOX_PADDING * 2 + 2;
  return 0;
};

// A closed Accordion is drawn as its header alone, the same sum the Accordion draws (Accordion.jsx:155): the header,
// its 7px and 3px padding and its 1px border top and bottom. With no header shown it takes no space.
export const collapsedAccordionHeight = ({ showHeader, headerHeight } = {}) => {
  const header = shownHeight(showHeader, headerHeight);
  return header === null ? 0 : header + CONTAINER_FORM_CANVAS_PADDING + 3 + 2;
};

// ─────────────────────────────────────────────────────────────────────────────
// List view: one row of components repeated per data row. Each row is as tall
// as its own content (a Text that grew in row 2 makes row 2 taller only), and
// the widget is its rows stacked plus its chrome.
// The engine works out each row's content bottom and passes it in.
// ─────────────────────────────────────────────────────────────────────────────

const PAGINATION_BAR_HEIGHT = 61; // The pagination bar under the rows. (Listview.jsx:241)
// 7px padding (Listview.jsx:80) and a 1px border (Listview.jsx:73), top and bottom, plus 2px for the canvas being
// 1px taller than the list (appCanvasUtils.js:597) and rounding.
const LISTVIEW_CHROME = 18;
const DEFAULT_ROWS_PER_PAGE = 10; // Listview.jsx:68

// Rows the current page draws. With data bound to the list, the selector holds
// the resolved rows themselves; with "Raw JSON" they are in `data`.
export const listviewRowCount = (properties = {}) => {
  const { dataSourceSelector, data, enablePagination = false, rowsPerPage } = properties;
  const rows = dataSourceSelector === 'rawJson' ? data : dataSourceSelector;
  const total = Array.isArray(rows) ? rows.length : 0;
  if (!enablePagination) return total;
  return Math.min(Number(rowsPerPage) || DEFAULT_ROWS_PER_PAGE, total);
};

// The height a row fits its content at: its content's bottom, or for an empty row the Row height property (the
// list's drawn height when that is not set). The row is drawn at it only with Dynamic height on; with it off the
// row stays at its Row height (ListviewSubcontainer.jsx:43) and its canvas scrolls what doesn't fit (appCanvas.scss:129).
export const listviewRowHeight = ({ contentBottom, properties = {}, savedHeight }) =>
  contentBottom > 0 ? contentBottom : (properties.rowHeight ?? savedHeight);

// The height to assume for a row that has not been sized yet: what the row's
// components fill as saved, else the Row height property, else the list's
// drawn height.
export const listviewFallbackRowHeight = ({ templateBottom, properties = {}, savedHeight }) =>
  templateBottom || properties.rowHeight || savedHeight || 0;

// Rows side by side in grid mode: each band of `columns` rows is as tall as
// its tallest row.
const stackBands = (rowHeights, columns) => {
  let total = 0;
  for (let first = 0; first < rowHeights.length; first += columns) {
    total += Math.max(...rowHeights.slice(first, first + columns));
  }
  return total;
};

/**
 * The List view widget's height: its rows stacked, plus a 1px border per row in list mode
 * (ListviewSubcontainer.jsx:68), the pagination bar and its chrome. Not floored at the drawn height; whether it may
 * go below that is the caller's call.
 * @param {object} options
 * @param {object} options.properties  the list's resolved properties
 * @param {Array<number|undefined>} options.rowHeights  each drawn row's height; undefined when not sized yet
 * @param {number} options.fallbackRowHeight  used for a row not sized yet (`listviewFallbackRowHeight`)
 */
export const listviewHeight = ({ properties = {}, rowHeights, fallbackRowHeight }) => {
  const heights = rowHeights.map((height) => height ?? fallbackRowHeight);
  const isGrid = properties.mode === 'grid';
  const columns = Math.max(Number(properties.columns) || 1, 1);

  const rows = isGrid ? stackBands(heights, columns) : heights.reduce((total, height) => total + height, 0);
  const rowBorders = properties.showBorder && !isGrid ? heights.length : 0;
  const pagination = properties.enablePagination ? PAGINATION_BAR_HEIGHT : 0;

  return rows + rowBorders + pagination + LISTVIEW_CHROME;
};

// A UI 2.0 Kanban card with a component hidden on it fits what is left, down to this. A chosen floor, not a drawn
// size: without it a card that hides most of its content stays at its card height, mostly empty.
const SHRUNK_CARD_MIN_HEIGHT = 40;

/**
 * One row of a UI 2.0 List view, or one card of its Kanban. Sized from its components like a native row, but keeps
 * 8px under the lowest one (UI2_ROW_CHROME) and never goes below the Row height (card height) the builder set.
 * A card with a component hidden on it may go below its card height, to 40: whether a card shows a component is
 * decided per card (from cardData).
 *
 * @param {object} options
 * @param {'ShadListView'|'ShadKanban'} options.componentType
 * @param {object} [options.properties]  the list's resolved properties
 * @param {number} options.contentBottom  the lowest bottom of the components on the row; for a card, leaving out the
 *   hidden ones
 * @param {boolean} [options.anyHidden]  a card with a component hidden on it
 * @returns {number}
 */
export const ui2RowHeight = ({ componentType, properties = {}, contentBottom, anyHidden = false }) => {
  const floor = ui2RowFloor(componentType, properties);
  if (heightHeldInView(componentType, properties)) return floor;
  const fitted = contentBottom + UI2_ROW_CHROME;
  if (anyHidden) return Math.max(SHRUNK_CARD_MIN_HEIGHT, fitted);
  return Math.max(floor, fitted);
};

// ─────────────────────────────────────────────────────────────────────────────
// Container height: how tall a container is drawn, from its contract
// (contracts.js), its state and its content.
//
// Pure. The engine works out the content (it solves the content canvas, sums
// the rows, lays out the flex children) and hands it over as getters, which
// are only called when the content decides the height: a container held at its
// drawn height, or hidden, never has its content solved.
// ─────────────────────────────────────────────────────────────────────────────

// The tab a Tabs shows before one is picked: its default tab if that is one of
// its tabs (a new Tabs' default is '0', its tabs t0, t1, t2), else the first
// visible one, or the first one when all are hidden (Tabs.jsx:119-125). Older
// Tabs keep their list under `tabs`.
const defaultTabId = (properties) => {
  const tabs = properties.tabItems || properties.tabs;
  if (!Array.isArray(tabs)) return properties.defaultTab;
  if (tabs.some((tab) => tab?.id === properties.defaultTab)) return properties.defaultTab;
  return (tabs.find((tab) => tab?.visible !== false) ?? tabs[0])?.id;
};

// A tab id, or undefined for "no tab": a Tabs reports '' as its currentTab
// until it mounts (its registered default), and that is not a tab.
const tabIdOrNone = (value) => (isTruthyOrZero(value) ? value : undefined);

/**
 * The canvas a container lays its components on: its own (`componentId`), or
 * for Tabs the active tab's (`<componentId>-<tabId>`). The active tab is the
 * one the Tabs reports as `currentTab`, else its default tab, else the first
 * visible one.
 */
export const getContentSlotId = ({ componentId, contract, properties = {}, currentTab }) => {
  if (contract?.contentSlot !== 'activeTab') return componentId;
  const activeTab = tabIdOrNone(currentTab) ?? tabIdOrNone(defaultTabId(properties));
  return isTruthyOrZero(activeTab) ? `${componentId}-${activeTab}` : componentId;
};

/**
 * @typedef {object} ContainerContent  The container's content, measured on demand by the engine.
 * @property {() => number} gridBottom  the lowest rendered bottom on its content canvas (`getContentSlotId`)
 * @property {() => {rowHeights: Array<number|undefined>, fallbackRowHeight: number}} rows  a List view's rows
 * @property {() => number} flexHeight  a FlexContainer's height (`resolveFlexContainerHeight`, chrome and floor included)
 * @property {() => number} jsonSchemaHeight  a Form generated from a JSON schema, as drawn
 */

/**
 * How tall a container is drawn. The first rule that applies decides it.
 *
 * @param {object} options
 * @param {string} options.componentType
 * @param {object} [options.properties]  resolved; for a module root, with the module instance's Dynamic height
 * @param {number} options.savedHeight  the height it was drawn at in the editor
 * @param {boolean} [options.visible]
 * @param {boolean} [options.isExpanded]  an Accordion's exposed state; open unless it says otherwise
 * @param {boolean} [options.isNestedInRow]  a List view drawn inside an outer list's row
 * @param {boolean} [options.jsonSchemaForm]  a Form generated from a JSON schema
 * @param {ContainerContent} options.content
 * @returns {number}
 */
export const resolveContainerHeight = ({
  componentType,
  properties = {},
  savedHeight,
  visible = true,
  isExpanded,
  isNestedInRow = false,
  jsonSchemaForm = false,
  content,
}) => {
  const contract = heightContractOf(componentType);
  if (!contract) return savedHeight;

  const isOpen = isExpanded ?? true;
  const followsExpansion = contract.followsExpansion === true;

  // Dynamic height off: held at its drawn height. An Accordion still follows being opened and closed, and a
  // FlexContainer card or row always fits its content (heightHeldInView).
  if (heightHeldInView(componentType, properties) && !followsExpansion) return savedHeight;

  // A closed Accordion is its header alone, or nothing while hidden.
  if (followsExpansion && !isOpen) return visible ? collapsedAccordionHeight(properties) : 0;

  // A List view is its rows stacked, hidden or not, and never below its drawn height unless it sits in an outer
  // list's row.
  if (contract.content === 'rows') {
    const stacked = listviewHeight({ properties, ...content.rows() });
    return isNestedInRow ? stacked : Math.max(stacked, savedHeight);
  }

  // Hidden: its drawn height. A modal's Visibility is its trigger button's, and it can still be opened from code.
  if (!visible && !contract.portal) return savedHeight;

  if (contract.content === 'flex') return content.flexHeight();

  // An open Accordion with Dynamic height off keeps its drawn height.
  if (followsExpansion && !properties.dynamicHeight) return savedHeight;

  // Its content plus its chrome. A Form generated from a JSON schema is measured as drawn, chrome included.
  const height = jsonSchemaForm
    ? content.jsonSchemaHeight()
    : content.gridBottom() + containerChrome(componentType, properties);

  // Never below its drawn height, except a module root whose module has Dynamic height on: it fits both ways.
  if (contract.moduleRoot && properties.dynamicHeight === true) return height;
  return Math.max(height, savedHeight);
};
