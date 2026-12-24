import { useEffect, useState } from 'react';

const DEFAULT_MAX_HEIGHT = 300;
const MIN_HEIGHT = 80;
const SEARCH_BOX_AND_GAP = 68;

/**
 * react-select picks the side of its menu once, when the menu opens. On a phone the keyboard opens after that and
 * covers the menu. This picks the side again when the visible height changes, and shortens the list if it must.
 */
export const useMenuPlacement = (isOpen, fieldRef, defaultPlacement) => {
  const [adjusted, setAdjusted] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    const viewport = window.visualViewport;
    const adjust = () => {
      const rect = fieldRef.current?.getBoundingClientRect();
      if (!rect) return;
      const visibleHeight = Math.min(viewport?.height ?? Infinity, window.innerHeight);
      const below = visibleHeight - rect.bottom - SEARCH_BOX_AND_GAP;
      const above = rect.top - SEARCH_BOX_AND_GAP;
      const goesAbove = below < DEFAULT_MAX_HEIGHT && above > below;
      setAdjusted({
        menuPlacement: goesAbove ? 'top' : 'bottom',
        maxMenuHeight: Math.max(MIN_HEIGHT, Math.min(DEFAULT_MAX_HEIGHT, goesAbove ? above : below)),
      });
    };
    window.addEventListener('resize', adjust);
    viewport?.addEventListener('resize', adjust);
    return () => {
      window.removeEventListener('resize', adjust);
      viewport?.removeEventListener('resize', adjust);
      setAdjusted(null);
    };
  }, [isOpen, fieldRef]);

  return (isOpen && adjusted) || { menuPlacement: defaultPlacement, maxMenuHeight: DEFAULT_MAX_HEIGHT };
};
