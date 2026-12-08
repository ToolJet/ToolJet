import { isTruthyOrZero } from '@/_helpers/appUtils';

// Where a widget's rendered layout lives.
// The engine writes each widget's rendered `top`/`height` to `temporaryLayouts` under the key built here,
// and the canvas finds the widget's box with the selector built here.

// A context is the row path of a widget inside a ListView (or another row-scoped container):
// null on the canvas, otherwise the row indices from the outermost list in.
// The same widget id has one rendered layout per row.

// null at the canvas, otherwise a non-empty array of row indices (row 0 kept).
export const normalizeLayoutContext = (contextIndices) => {
  if (contextIndices === null || contextIndices === undefined) return null;
  const indices = Array.isArray(contextIndices) ? contextIndices : [contextIndices];
  const normalized = indices.filter(isTruthyOrZero);
  return normalized.length > 0 ? normalized : null;
};

// The `data-layout-context` value on a widget's box - WidgetWrapper.jsx
export const serializeLayoutContext = (contextIndices) => normalizeLayoutContext(contextIndices)?.join('.') ?? 'root';

// Key of a widget's rendered layout in `temporaryLayouts`.
// Inside an embedded module the key is prefixed with the module instance:
// one module used twice has the same component ids in both.
export const getDynamicLayoutKey = (componentId, contextIndices, moduleId = 'canvas') => {
  const context = normalizeLayoutContext(contextIndices);
  const key = context ? `${componentId}-${context.join('.')}` : componentId;
  return moduleId && moduleId !== 'canvas' ? `${moduleId}::${key}` : key;
};

// Finds the widget's box. WidgetWrapper renders the attributes it matches.
export const getDynamicElementSelector = (componentId, contextIndices, moduleId) =>
  `.ele-${componentId}[data-layout-context="${serializeLayoutContext(contextIndices)}"]` +
  `[data-module-id="${moduleId || 'canvas'}"]`;

// Where the widget is drawn now: its saved layout with the drawn top and height over it. Null without a saved layout.
export const getEffectiveLayout = (
  componentId,
  currentLayout,
  components,
  temporaryLayouts,
  contextIndices,
  moduleId = 'canvas'
) => {
  const saved = components?.[componentId]?.layouts?.[currentLayout];
  if (!saved) return null;
  return { ...saved, ...temporaryLayouts?.[getDynamicLayoutKey(componentId, contextIndices, moduleId)] };
};
