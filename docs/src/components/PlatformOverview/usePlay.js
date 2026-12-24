import { useEffect, useRef, useState } from 'react';
import { useInView } from 'motion/react';

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Plays steps 0 to `last` in a loop while the element is on screen. `holds` is
 * how long each step stays, in ms. Spread `hold` onto the element: the loop
 * pauses while the reader points at it or moves keyboard focus into it, and
 * carries on from the same step afterwards. `go` jumps to a step, for scenes
 * that readers can click through. Readers who prefer less motion get the last
 * step, with no playback.
 */
export default function usePlay(last, holds) {
  const ref = useRef(null);
  const visible = useInView(ref, { amount: 0.3 });
  const [step, setStep] = useState(0);
  const [still, setStill] = useState(false);
  const [pointer, setPointer] = useState(false);
  const [focus, setFocus] = useState(false);

  useEffect(() => {
    if (!reducedMotion()) return;
    setStill(true);
    setStep(last);
  }, [last]);

  const running = visible && !still && !pointer && !focus;

  useEffect(() => {
    if (!running) return undefined;
    const id = setTimeout(() => setStep((s) => (s >= last ? 0 : s + 1)), holds[step] ?? 1500);
    return () => clearTimeout(id);
  }, [running, step, last, holds]);

  const hold = {
    // A tap on a touch screen is not a hover: it should not stop the loop.
    onPointerEnter: (e) => e.pointerType !== 'touch' && setPointer(true),
    onPointerLeave: () => setPointer(false),
    // Only keyboard focus holds; a mouse click on a tab should not keep it paused.
    onFocus: (e) => e.target.matches(':focus-visible') && setFocus(true),
    onBlur: (e) => !e.currentTarget.contains(e.relatedTarget) && setFocus(false),
  };

  return { ref, step, ended: step >= last, hold, go: setStep };
}
