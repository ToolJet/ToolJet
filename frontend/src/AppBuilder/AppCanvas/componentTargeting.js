// The existing Selecto / Moveable eligibility marker, shared with context menus.
export const COMPONENT_TARGET_SELECTOR = '.moveable-box';

export const resolveCanvasComponentElement = (target) => target?.closest?.(COMPONENT_TARGET_SELECTOR) ?? null;

// Mousedown that opens a context menu: right button, or Ctrl+click on macOS only.
export const isContextMenuMouseDown = (event) =>
  event.button === 2 || (event.button === 0 && event.ctrlKey && /mac/i.test(navigator.platform));
