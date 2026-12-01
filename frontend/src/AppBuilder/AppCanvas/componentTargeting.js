// The existing Selecto / Moveable eligibility marker, shared with context menus.
export const COMPONENT_TARGET_SELECTOR = '.moveable-box';

export const resolveCanvasComponentElement = (target) => target?.closest?.(COMPONENT_TARGET_SELECTOR) ?? null;
