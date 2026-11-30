import { useEffect, useRef } from 'react';

/*
  Panels that share the editor's right side (the right sidebar, Code mode's Code panel, any added later) are open one at
  a time: when one opens, every other open one closes. A panel joins by calling useExclusivePanel with its own id, its
  open state and how it closes; no panel needs to know which others exist.
*/

// id -> { isOpen(), close() }, for the panels mounted now.
const panels = new Map();

/** Closes every open panel except `id`. */
export const closeOtherPanels = (id) => {
  panels.forEach((panel, otherId) => {
    if (otherId !== id && panel.isOpen()) panel.close();
  });
};

/**
 * Registers a panel for as long as the calling component is mounted. When `open` turns true (or the panel mounts open),
 * the other open panels close.
 */
export const useExclusivePanel = (id, open, close) => {
  const latest = useRef({ open, close });
  latest.current = { open, close };

  useEffect(() => {
    const panel = { isOpen: () => !!latest.current.open, close: () => latest.current.close() };
    panels.set(id, panel);
    return () => {
      if (panels.get(id) === panel) panels.delete(id);
    };
  }, [id]);

  useEffect(() => {
    if (open) closeOtherPanels(id);
  }, [id, open]);
};
