import { resolveCanvasComponentElement } from '@/AppBuilder/AppCanvas/componentTargeting';

// Native editing surfaces keep their own text selection and editing menus.
export const isNativeEditingTarget = (target) =>
  !!target?.closest?.(
    'input, textarea, select, iframe, [contenteditable="true"], [contenteditable=""], .cm-editor, .CodeMirror, .monaco-editor, .ql-editor'
  );

export const resolveComponentMenuElement = (target) => {
  if (isNativeEditingTarget(target)) return null;
  const component = resolveCanvasComponentElement(target);
  if (!component) return null;
  // Right-click must not turn a mirrored row into an action on its template.
  // Module internals intentionally select the editable outer module instance.
  const wrapper = target?.closest?.('[widgetid]');
  if (wrapper !== component && component.getAttribute('component-type') !== 'ModuleViewer') return null;
  return component;
};

export const clampComponentMenuPosition = (point, menu, viewport) => ({
  left: Math.max(8, Math.min(point.x, viewport.width - menu.width - 8)),
  top: Math.max(8, Math.min(point.y, viewport.height - menu.height - 8)),
});
