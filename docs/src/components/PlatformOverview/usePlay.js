import { useEffect, useRef, useState } from 'react';
import { useInView } from 'motion/react';

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Steps from 0 to `last` once the element scrolls into view, then stops.
 * `holds` is how long each step stays, in ms. Readers who prefer less motion
 * get the last step at once. `go` jumps to a step and stops the playback,
 * for scenes that readers can also click through.
 * With `loop`, the last step is followed by step 0 again, and `paused` holds
 * the current step (for example while the reader hovers over part of it).
 */
export default function usePlay(last, holds, { loop = false, paused = false } = {}) {
  const ref = useRef(null);
  const seen = useInView(ref, { once: true, amount: 0.45 });
  const [step, setStep] = useState(0);
  const [run, setRun] = useState(0); // 0: not playing
  const [still, setStill] = useState(false); // reduced motion: no playback at all

  useEffect(() => {
    if (!seen) return;
    if (reducedMotion()) {
      setStill(true);
      setStep(last);
    } else setRun(1);
  }, [seen, last]);

  useEffect(() => {
    if (!run || paused || (step >= last && !loop)) return undefined;
    const id = setTimeout(() => setStep((s) => (s >= last ? 0 : s + 1)), holds[step] ?? 1500);
    return () => clearTimeout(id);
  }, [run, step, last, holds, loop, paused]);

  const replay = () => {
    setStep(0);
    setRun((n) => n + 1);
  };
  const go = (s) => {
    setRun(0);
    setStep(s);
  };

  return { ref, step, ended: !loop && step >= last, still, replay, go };
}
