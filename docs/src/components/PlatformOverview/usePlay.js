import { useEffect, useRef, useState } from 'react';
import { useInView } from 'motion/react';

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Plays steps 0 to `last` in a loop. `holds` is how long each step stays, in ms.
 *
 * - Playback starts the moment the element scrolls into view, and the first
 *   step's entrance animations play then, not at page load while it is off screen.
 * - It pauses while the reader moves the pointer over it or moves keyboard focus
 *   into it, and resumes where it stopped. A page scrolling under a resting
 *   pointer is not a hover, so it does not pause.
 * - `go` jumps to a step, for scenes that readers can click through.
 * - Readers who prefer less motion get the last step, with no playback.
 *
 * Spread `frame` onto the figure and pass `meter` to its Caption.
 */
export default function usePlay(last, holds) {
  const ref = useRef(null);
  const visible = useInView(ref, { amount: 0.3 });
  const [step, setStep] = useState(0);
  // `armed` turns on after hydration, so the server-rendered page never waits.
  const [armed, setArmed] = useState(false);
  const [seen, setSeen] = useState(false);
  const [still, setStill] = useState(false);
  const [pointer, setPointer] = useState(false);
  const [focus, setFocus] = useState(false);
  const left = useRef(null); // { step, ms }: time left on a step when it paused

  useEffect(() => {
    if (reducedMotion()) {
      setStill(true);
      setStep(last);
    } else setArmed(true);
  }, [last]);

  useEffect(() => {
    if (visible) setSeen(true);
    else setPointer(false);
  }, [visible]);

  const running = visible && !still && !pointer && !focus;
  const ms = holds[step] ?? 1500;

  useEffect(() => {
    if (!running) return undefined;
    const wait = left.current?.step === step ? left.current.ms : ms;
    const start = Date.now();
    left.current = null;
    const id = setTimeout(() => setStep((s) => (s >= last ? 0 : s + 1)), wait);
    return () => {
      clearTimeout(id);
      left.current = { step, ms: Math.max(0, wait - (Date.now() - start)) };
    };
  }, [running, step, last, ms]);

  const waiting = armed && !seen;
  const frame = {
    ref,
    'data-wait': waiting || undefined,
    // Moving the pointer is a hover; a tap on a touch screen is not.
    onPointerMove: (e) => e.pointerType !== 'touch' && !pointer && setPointer(true),
    onPointerLeave: () => setPointer(false),
    // Only keyboard focus holds; a mouse click on a tab should not keep it paused.
    onFocus: (e) => e.target.matches(':focus-visible') && setFocus(true),
    onBlur: (e) => !e.currentTarget.contains(e.relatedTarget) && setFocus(false),
  };
  const meter = still ? null : { step, ms, running, paused: visible && (pointer || focus) };

  return { frame, step, ended: step >= last, go: setStep, meter, waiting };
}
