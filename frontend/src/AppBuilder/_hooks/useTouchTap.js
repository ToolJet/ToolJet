import { useEffect, useRef } from 'react';
import { useStableCallback } from './useStableCallback';

const TAP_SLOP_PX = 10;

/** Tells a tap from a swipe: the finger must stay within a few pixels of where it went down. */
const createTapTracker = () => {
  let start = null;
  const hasMoved = (touch) =>
    Math.abs(touch.clientX - start.x) > TAP_SLOP_PX || Math.abs(touch.clientY - start.y) > TAP_SLOP_PX;
  return {
    start(event) {
      const [touch] = event.touches;
      start = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
    },
    move(event) {
      if (start && hasMoved(event.touches[0])) start = null;
    },
    /** True when the touch that ends now is a tap. */
    end(event) {
      const isTap = !!start && !hasMoved(event.changedTouches[0]);
      start = null;
      return isTap;
    },
    cancel() {
      start = null;
    },
  };
};

/** Touch props for an element that acts on a tap, and lets a swipe scroll the page. */
export const useTouchTap = (onTap) => {
  const trackerRef = useRef(null);
  trackerRef.current ??= createTapTracker();
  const tracker = trackerRef.current;
  return {
    onTouchStart: tracker.start,
    onTouchMove: tracker.move,
    onTouchCancel: tracker.cancel,
    onTouchEnd: (event) => {
      if (tracker.end(event)) onTap(event);
    },
  };
};

/**
 * Calls `onPress` for a mouse press or a tap anywhere in the document; the caller checks if it is outside its menu.
 * A tap needs its own listener: react-select cancels `touchend`, so a tap on another select sends no mousedown.
 */
export const useDocumentPress = (onPress, { enabled = true, capture = true } = {}) => {
  const handler = useStableCallback(onPress);
  useEffect(() => {
    if (!enabled) return;
    const tracker = createTapTracker();
    const onTouchEnd = (event) => {
      if (tracker.end(event)) handler(event);
    };
    const listeners = [
      ['mousedown', handler],
      ['touchstart', tracker.start],
      ['touchmove', tracker.move],
      ['touchcancel', tracker.cancel],
      ['touchend', onTouchEnd],
    ];
    listeners.forEach(([type, listener]) => document.addEventListener(type, listener, { capture, passive: true }));
    return () => listeners.forEach(([type, listener]) => document.removeEventListener(type, listener, { capture }));
  }, [enabled, capture, handler]);
};
