import { MODAL_TYPES, TABS_TYPES } from '@/AppBuilder/AppCanvas/appCanvasConstants';
import { SDK_COMPONENT_TYPES } from '@/AppBuilder/_helpers/sdkComponentTypes';

// ─────────────────────────────────────────────────────────────────────────────
// Height contracts: how each container type takes part in dynamic height.
// The one place that lists them; a widget type not listed here is a leaf: it
// is measured, never solved.
//
//   content: 'grid'   children are placed by the solver; the container's
//                     height follows its lowest rendered child.
//   content: 'rows'   children are a row template repeated per data row
//                     (List view); the container's height is its rows stacked.
//   content: 'flex'   children are placed by flex rules; only their heights
//                     are written.
//
//   contentSlot: 'activeTab'  the children live on the active tab's canvas,
//                     not on the container's own one (Tabs).
//   portal: true      the body renders outside the grid (Modal): it is sized,
//                     but never pushes the widgets around its trigger.
//   followsExpansion: true  the height follows being opened and closed even
//                     with Dynamic height off (Accordion).
//   moduleRoot: true  the root of an embedded module: drawn flush with the
//                     Module widget, which takes its height from it.
//   measured          the widget draws its own rows, so it is measured like a leaf.
//                     Its row count comes from the store (moduleScope.rowCountOf),
//                     not its properties.
//   rowFit: 'fitted'  its components plus 8px, never below the Row height (UI 2.0 List view)
//   rowFit: 'card'    the same, leaving out components hidden on the card (UI 2.0 Kanban)
//   rowFit: 'host'    by the component's host, usePackHost (SDK components)
//
// Kept in the frontend rather than on the widget definitions: only the canvas
// reads them, and a definition key would ride along on every component of
// every app the server sends. Component pack containers with rows of their own
// (UI 2.0 List view, Kanban) follow the pack rules, not a contract here.
// ─────────────────────────────────────────────────────────────────────────────

const GRID = { content: 'grid' };
const ACTIVE_TAB = { content: 'grid', contentSlot: 'activeTab' };
const MODAL_BODY = { content: 'grid', portal: true };
const SDK_ROWS = { content: 'rows', measured: true, rowFit: 'host' };

export const HEIGHT_CONTRACTS = {
  Container: GRID,
  Form: GRID,
  Accordion: { content: 'grid', followsExpansion: true },
  ModuleContainer: { content: 'grid', moduleRoot: true },
  Listview: { content: 'rows' },
  FlexContainer: { content: 'flex' },
  ShadListView: { content: 'rows', measured: true, rowFit: 'fitted' },
  ShadKanban: { content: 'rows', measured: true, rowFit: 'card' },
  ...Object.fromEntries(SDK_COMPONENT_TYPES.map((type) => [type, SDK_ROWS])),
  // Tabs and Modal share their canvases with their UI 2.0 skins.
  ...Object.fromEntries(TABS_TYPES.map((type) => [type, ACTIVE_TAB])),
  ...Object.fromEntries(MODAL_TYPES.map((type) => [type, MODAL_BODY])),
};

// The contract of a widget type, or null for a leaf.
// `hasOwn` keeps names like `toString` from resolving to Object.prototype members.
export const heightContractOf = (componentType) =>
  Object.hasOwn(HEIGHT_CONTRACTS, componentType) ? HEIGHT_CONTRACTS[componentType] : null;
