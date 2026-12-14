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
  'Accordion',
];

export const DEFAULT_CANVAS_WIDTH = 1292;

export const APP_HEADER_HEIGHT = 48;

export const QUERY_PANE_HEIGHT = 40; // This represents pane that contains trigger to toggle query panel

export const LEFT_SIDEBAR_WIDTH = {
  tooljetai: 440,
  default: 350,
};

export const RIGHT_SIDEBAR_WIDTH = 300;

export const PAGES_SIDEBAR_WIDTH_EXPANDED = 256;

export const PAGES_SIDEBAR_WIDTH_COLLAPSED = 54;

export const SUBCONTAINER_WIDGETS = ['Container', 'Tabs', 'Listview', 'Kanban', 'Form', 'Accordion', 'FlexContainer'];

export const SLOT_SUPPORTED_WIDGETS = ['Container', 'Form', 'ModalV2', 'Accordion'];

// Subcontainer widget types that use per-row resolution (customResolvables)
export const ROW_SCOPED_WIDGET_TYPES = ['Listview', 'Kanban', 'Table'];

// Maps per-row subcontainer type → custom resolvable key used inside {{ }} expressions
export const ROW_SCOPED_RESOLVABLE_KEY_MAP = { Listview: 'listItem', Kanban: 'cardData', Table: 'rowData' };

// Max allowed nesting levels per widget type. Add a new entry to restrict any future widget.
export const NESTING_LEVEL_LIMITS = { Listview: 2, Table: 3 };

export const CONTAINER_FORM_CANVAS_PADDING = 7;

export const WIDGET_BORDER_WIDTH = 1;

export const SUBCONTAINER_CANVAS_BORDER_WIDTH = 1;

export const BOX_PADDING = 2;

export const DROPPABLE_PARENTS = new Set([
  'Calendar',
  'Kanban',
  'Form',
  'Tabs',
  'Modal',
  'ModalV2',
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
