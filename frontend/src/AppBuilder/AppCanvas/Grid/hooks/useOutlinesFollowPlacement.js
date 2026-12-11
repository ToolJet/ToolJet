import { useLayoutEffect } from 'react';
import useStore from '@/AppBuilder/_stores/store';
import useTransientStore from '@/AppBuilder/_stores/transientStore';
import { isMidGesture } from '@/AppBuilder/_stores/dynamicHeight/scheduler';

// Measures the outlines of `ids` again. With one widget selected Moveable keeps a manager per widget (an individual
// group), so only those are measured; a group selection draws one box around all of them, measured as a whole.
const measureOutlines = (moveable, ids) => {
  if (!moveable) return;
  const managers = moveable.props?.individualGroupable ? moveable.moveable?.moveables : null;
  if (!Array.isArray(managers)) {
    moveable.updateRect();
    return;
  }
  for (const manager of managers) {
    if (ids.has(manager.props?.target?.id)) manager.updateRect();
  }
};

// The outlines someone can see: the selected widgets', and the hovered one's.
const visibleOutlines = () => {
  const ids = new Set(useStore.getState().selectedComponents);
  const hovered = useTransientStore.getState().hoveredComponentForGrid;
  if (hovered) ids.add(hovered);
  return ids;
};

/** Measures again the outlines someone can see: after widgets slid into place (settleAfterDrop), say. */
export const measureVisibleOutlines = (moveable) => measureOutlines(moveable, visibleOutlines());

/**
 * Keeps the selection outline on a widget that dynamic height moves or grows.
 *
 * Moveable draws the outline as its own element and measures the widget only when asked; Grid asks when the selection
 * or a saved layout changes, and a dynamic height pass changes neither. So after every pass that moved something (it
 * writes new rendered layouts; a pass that moves nothing writes none) the visible outlines are measured again, before
 * the browser paints. Every pass, not only one that moved a selected widget: a widget inside a container that grew
 * moves on the page while its own rendered layout stays the same.
 *
 * The other widgets' outlines are hidden, and show only on hover: a widget the pass moved has its outline measured
 * when it is hovered, rather than every outline after every pass.
 *
 * Nothing is measured while a widget is dragged or resized, where Moveable draws what the pointer does; passes wait
 * then too (scheduler.isMidGesture), and the outlines are measured once it is let go.
 *
 * @param {{ current: object | null }} moveableRef  Grid's Moveable
 */
export const useOutlinesFollowPlacement = (moveableRef) => {
  const temporaryLayouts = useStore((state) => state.temporaryLayouts);
  const midGesture = useStore(isMidGesture);
  const hovered = useTransientStore((state) => state.hoveredComponentForGrid);

  // moveableRef is a ref: read when the effects run.
  useLayoutEffect(() => {
    if (midGesture) return;
    measureOutlines(moveableRef.current, visibleOutlines());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [temporaryLayouts, midGesture]);

  useLayoutEffect(() => {
    if (midGesture || !hovered) return;
    measureOutlines(moveableRef.current, new Set([hovered]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hovered]);
};
