import React from 'react';
import { createPortal } from 'react-dom';
import useStore from '@/AppBuilder/_stores/store';

export const DragResizeGhostWidget = () => {
  const draggingComponentId = useStore((state) => state.draggingComponentId);
  const isGroupDragging = useStore((state) => state.isGroupDragging);
  const isGroupResizing = useStore((state) => state.isGroupResizing);
  const resizingComponentId = useStore((state) => state.resizingComponentId);

  if (!draggingComponentId && !resizingComponentId && !isGroupDragging && !isGroupResizing) return null;

  const ghost = (
    <div
      id="moveable-ghost-widget"
      style={{
        zIndex: 1060,
        position: 'absolute',
        // The fill, not the element, is see-through: what is drawn inside it (the minimum guide while a grown widget is
        // resized) keeps its own colour.
        background: 'rgba(217, 226, 252, 0.7)',
        pointerEvents: 'none',
        left: 0,
        top: 0,
      }}
    />
  );

  const ghostHost = document.getElementsByClassName('tj-canvas-area')?.[0] || document.getElementById('real-canvas');

  return ghostHost ? createPortal(ghost, ghostHost) : ghost;
};
