import { COMPONENT_TARGET_SELECTOR, isContextMenuMouseDown } from '@/AppBuilder/AppCanvas/componentTargeting';
import { useCallback, useEffect, useRef, useState } from 'react';
import useStore from '@/AppBuilder/_stores/store';
import { componentMenuTarget, isComponentMenuTargetValid } from './componentMenuActions';
import { isNativeEditingTarget, resolveComponentMenuElement } from './componentContextMenuUtils';

export const useComponentContextMenu = ({ enabled, moduleId = 'canvas', canvasRef }) => {
  const [menu, setMenu] = useState(null);
  const restoreFocus = useRef(null);
  const pageId = useStore((state) => state.modules[moduleId]?.currentPageId);
  const versionId = useStore((state) => state.currentVersionId);
  const appId = useStore((state) => state.getAppId());
  const owner = useStore((state) => state.componentMenuOwner);
  const componentExists = useStore((state) => !menu || isComponentMenuTargetValid(state, menu.target));
  const dragging = useStore((state) => state.draggingComponentId || state.resizingComponentId);
  const close = useCallback(() => {
    setMenu(null);
    const element = restoreFocus.current;
    if (element?.isConnected) element.focus?.({ preventScroll: true });
    restoreFocus.current = null;
  }, []);

  useEffect(() => {
    close();
  }, [enabled, moduleId, pageId, versionId, appId, close]);
  useEffect(() => {
    if (!componentExists || dragging) close();
  }, [componentExists, dragging, close]);

  useEffect(() => {
    if (owner !== 'canvas') close();
  }, [owner, close]);

  const open = useCallback(
    (event, element, keyboard = false) => {
      if (!enabled || !element || dragging) return;
      const state = useStore.getState();
      const targetModule = element.getAttribute('data-module-id') || moduleId;
      const componentId = element.getAttribute('widgetid');
      const target = componentMenuTarget(state, componentId, targetModule);
      if (!isComponentMenuTargetValid(state, target)) return;
      event.preventDefault();
      event.stopPropagation();
      state.setSelectedComponents([componentId]);
      state.setComponentMenuOwner('canvas');
      const rect = keyboard ? element.getBoundingClientRect() : null;
      restoreFocus.current = document.activeElement;
      setMenu({
        target,
        position: keyboard ? { x: rect.left + 12, y: rect.top + 12 } : { x: event.clientX, y: event.clientY },
      });
    },
    [enabled, moduleId, dragging]
  );

  const canvasHandlers = enabled
    ? {
        onContextMenuCapture: (event) => {
          let element = resolveComponentMenuElement(event.target);
          // Moveable's group area covers the actual components. Hit-test only that
          // overlay, and inspect the first underlying surface (never tunnel through inputs/rows).
          if (!element && event.target?.closest?.('.moveable-area')) {
            const hit = document
              .elementsFromPoint?.(event.clientX, event.clientY)
              .find(
                (candidate) =>
                  !candidate.closest('.moveable-control-box, .moveable-area') && canvasRef?.current?.contains(candidate)
              );
            element = resolveComponentMenuElement(hit);
          }
          open(event, element);
        },
        onMouseDownCapture: (event) => {
          // Stop Moveable/Selecto's mousedown path without suppressing native editing.
          if (isContextMenuMouseDown(event) && resolveComponentMenuElement(event.target)) {
            event.stopPropagation();
          }
        },
        onKeyDownCapture: (event) => {
          if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return;
          if (isNativeEditingTarget(event.target)) return;
          let element = resolveComponentMenuElement(event.target);
          if (!element) {
            const selected = useStore.getState().selectedComponents;
            if (selected.length !== 1) return;
            element = Array.from(canvasRef?.current?.querySelectorAll(COMPONENT_TARGET_SELECTOR) || []).find(
              (candidate) => candidate.getAttribute('widgetid') === selected[0]
            );
          }
          open(event, element, true);
        },
      }
    : {};

  return {
    target: enabled && owner === 'canvas' && componentExists && !dragging ? menu?.target : null,
    position: menu?.position,
    canvasHandlers,
    close,
  };
};
