import { isSdkComponentType } from '@/AppBuilder/_helpers/sdkComponentTypes';
export const NO_OF_GRIDS = 43;

export const GRID_HEIGHT = 10;

export const HIDDEN_COMPONENT_HEIGHT = 0;

export const CANVAS_WIDTHS = Object.freeze({
  deviceWindowWidth: 450,
  leftSideBarWidth: 48,
  rightSideBarWidth: 300,
});

export const WIDGETS_WITH_DEFAULT_CHILDREN = [
  'Listview',
  'Tabs',
  'Form',
  'Kanban',
  'Container',
  'ModalV2',
  'ShadDialog',
  'ShadListView',
  'Accordion',
];

export const DEFAULT_CANVAS_WIDTH = 1292;

export const APP_HEADER_HEIGHT = 48;

export const QUERY_PANE_HEIGHT = 40; // This represents pane that contains trigger to toggle query panel

// The AI chat panel: a fixed 400px, border included (popover.scss `.PopoverContent.tooljetai` matches it).
export const AI_CHAT_WIDTH = 400;

export const LEFT_SIDEBAR_WIDTH = {
  tooljetai: AI_CHAT_WIDTH,
  // Wider than the default: see `.PopoverContent.security`. The canvas has to clear it or it covers the app.
  security: 520,
  // `.PopoverContent.access` is 420 wide: at the default the panel covered the app's left edge and the locked banner.
  access: 420,
  default: 350,
};

export const RIGHT_SIDEBAR_WIDTH = 300;

export const PAGES_SIDEBAR_WIDTH_EXPANDED = 256;

export const PAGES_SIDEBAR_WIDTH_COLLAPSED = 54;

// Widgets with the Tabs contract (tabItems, currentTab, per-tab canvases `<id>-<tabId>`): the native Tabs and the
// shadcn/ui pack's (experiment).
export const TABS_TYPES = ['Tabs', 'ShadTabs'];
export const isTabsType = (componentType) => TABS_TYPES.includes(componentType);
// The modal containers: ModalV2 and the shadcn pack's Dialog, which is ModalV2 in the pack's look (same slots,
// canvases, open/close and show), so every ModalV2 special case applies to both.
export const MODAL_TYPES = ['ModalV2', 'ShadDialog'];
export const isModalType = (componentType) => MODAL_TYPES.includes(componentType);

export const SUBCONTAINER_WIDGETS = [
  'Container',
  'Tabs',
  'Listview',
  'Kanban',
  'Form',
  'Accordion',
  'FlexContainer',
  // shadcn/ui pack Kanban (experiment): its custom card layout is a per-card canvas, as the native Kanban's.
  'ShadKanban',
  'ShadTabs',
  'ShadListView',
];

export const SLOT_SUPPORTED_WIDGETS = ['Container', 'Form', 'ModalV2', 'Accordion'];

// Subcontainer widget types that use per-row resolution (customResolvables)
// A LibraryComponent or PackComponent is row-scoped where it draws rows of components (ToolJet.RowSlot): its rows'
// children are parented to it directly, while its named slots are `<id>-<slot>` canvases.
export const ROW_SCOPED_WIDGET_TYPES = [
  'Listview',
  'Kanban',
  'Table',
  'ShadKanban',
  'ShadListView',
  'LibraryComponent',
  'PackComponent',
];

/**
 * Whether a child whose parent link is `parentId` (a component id, or `<componentId>-<suffix>`) sits in a row of
 * `parentType`, the type of `baseParentId`. A pack or library component is row-scoped only through its ToolJet.RowSlot
 * rows, whose children name it directly: a child of one of its named slots (`<componentId>-<slotName>`) is an ordinary
 * widget and reads its siblings as any other does.
 */
export const isRowScopedParent = (parentType, parentId, baseParentId) =>
  ROW_SCOPED_WIDGET_TYPES.includes(parentType) && !(isSdkComponentType(parentType) && parentId !== baseParentId);

// Maps per-row subcontainer type → custom resolvable key used inside {{ }} expressions
export const ROW_SCOPED_RESOLVABLE_KEY_MAP = {
  Listview: 'listItem',
  Kanban: 'cardData',
  Table: 'rowData',
  ShadKanban: 'cardData',
  ShadListView: 'listItem',
  LibraryComponent: 'listItem',
  PackComponent: 'listItem',
};

// Max allowed nesting levels per widget type. Add a new entry to restrict any future widget.
export const NESTING_LEVEL_LIMITS = { Listview: 2, Table: 3, ShadListView: 2 };

export const CONTAINER_FORM_CANVAS_PADDING = 7;

export const WIDGET_BORDER_WIDTH = 1;

export const SUBCONTAINER_CANVAS_BORDER_WIDTH = 1;

export const BOX_PADDING = 2;

export const DROPPABLE_PARENTS = new Set([
  'Calendar',
  'Kanban',
  'ShadKanban',
  'ShadTabs',
  'ShadListView',
  'Form',
  'Tabs',
  'Modal',
  'ModalV2',
  'ShadDialog',
  'Listview',
  'Container',
  'Accordion',
  'Table',
  'ModuleContainer',
  'FlexContainer',
]);
export const TAB_CANVAS_PADDING = 8;

export const MODAL_CANVAS_PADDING = 5;

export const LISTVIEW_CANVAS_PADDING = 7;

export const HOVER_CLICK_OUTLINE_BORDER = 1;

export const decimalToHex = (alpha) => (alpha === 0 ? '00' : Math.round(255 * alpha).toString(16));

export const TOP_ALIGNMENT_HEIGHT_INCREMENT = 20;

export const PAGE_CANVAS_HEADER_HEIGHT = 60;

export const PAGE_CANVAS_FOOTER_HEIGHT = 60;

export const PAGE_CANVAS_HEADER_FOOTER_PADDING = 5;

// Progress widgets whose label property is seeded with the widget's own value binding on drop.
export const PROGRESS_LABEL_KEYS = { CircularProgressBar: 'text', ProgressBar: 'label' };

// Property values set only when a widget is dropped on the canvas. They stay out of the shared widget
// definition because the server merges definition defaults into saved components on load: a Table saved
// before "Show record count" existed has no value and must keep showing its count only with pagination.
export const NEW_WIDGET_PROPERTY_DEFAULTS = {
  Table: { showRecordCount: { value: '{{true}}' } },
};
