import React, { useEffect, useRef, useState } from 'react';
import { useInView } from 'motion/react';
import { RotateCcw } from 'lucide-react';

const SCREEN = { w: 1280, h: 760 };
const PHONE = '(max-width: 640px)';
const TRAVEL = 620; // cursor on its way to a target, ms
const PRESS = 150;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Centre of [data-qs=key], in screen pixels, whatever the camera is doing. */
function locate(screen, size, key) {
  const el = key && screen?.querySelector(`[data-qs="${key}"]`);
  if (!el) return null;
  const base = screen.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  const k = base.width / size.w || 1;
  return { x: (r.left - base.left + Math.min(r.width / 2, 220 * k)) / k, y: (r.top - base.top + r.height / 2) / k };
}

/**
 * Demo: a product screen that plays its steps once when it scrolls into view,
 * stops on the last one, and can be replayed.
 *
 * Each step has:
 *   say    caption under the screen; carries over
 *   set    props this step adds for the screen; steps build on each other
 *   hold   how long the step stays, in ms
 *   click  data-qs of the element the cursor clicks to get INTO this step
 *   drag   { to, label }: carry the clicked element to this data-qs, then drop it
 *   view   { x, y, w } part of the screen to show; carries over
 *   phone  the same, for phones
 *
 * `phoneSize` lets the screen lay itself out for a phone instead of being cropped.
 * `live` makes the last step usable, for a screen that ends on a link.
 */
export default function Demo({ label, steps, screen: Screen, screenProps, phoneSize, live }) {
  const box = useRef(null);
  const world = useRef(null);
  const last = steps.length - 1;
  const seen = useInView(box, { once: true, amount: 0.5 });
  const [{ width, small }, setSize] = useState({ width: 0, small: false });
  const [step, setStep] = useState(0);
  const [run, setRun] = useState(0); // 0: not played yet
  const [cursor, setCursor] = useState({ x: SCREEN.w / 2, y: SCREEN.h * 0.7 });

  useEffect(() => {
    const size = new ResizeObserver(([e]) => setSize({ width: e.contentRect.width, small: window.matchMedia(PHONE).matches }));
    size.observe(box.current);
    return () => size.disconnect();
  }, []);

  // Play once in view. Readers who prefer less motion get the result, and can still press Replay.
  useEffect(() => {
    if (!seen) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setStep(last);
    else setRun(1);
  }, [seen, last]);

  const size = small && phoneSize ? phoneSize : SCREEN;

  useEffect(() => {
    if (!run || step === last) {
      setCursor((c) => ({ ...c, on: false, press: false, carry: null }));
      return undefined;
    }
    const { hold = 900 } = steps[step];
    const { click, drag } = steps[step + 1];
    const timers = [];
    const at = (ms, fn) => timers.push(setTimeout(fn, ms));
    if (click) {
      at(hold, () => setCursor((c) => ({ ...c, ...locate(world.current, size, click), on: true, press: false })));
      at(hold + TRAVEL, () => setCursor((c) => ({ ...c, press: true })));
      let end = hold + TRAVEL + PRESS;
      if (drag) {
        at(end, () => setCursor((c) => ({ ...c, ...locate(world.current, size, drag.to), press: false, carry: drag.label })));
        end += TRAVEL + PRESS;
      }
      at(end, () => {
        setCursor((c) => ({ ...c, press: false, carry: null }));
        setStep(step + 1);
      });
    } else at(hold, () => setStep(step + 1));
    return () => timers.forEach(clearTimeout);
  }, [run, step, steps, last, size]);

  const replay = () => {
    setCursor({ x: SCREEN.w / 2, y: SCREEN.h * 0.7 });
    setStep(0);
    setRun((n) => n + 1);
  };

  const past = steps.slice(0, step + 1);
  const latest = (key) => past.reduce((found, s) => s[key] ?? found, undefined);
  const props = Object.assign({}, screenProps, ...past.map((s) => s.set));
  const ended = step === last;

  const ratio = SCREEN.w / SCREEN.h;
  const phoneRatio = phoneSize ? phoneSize.w / phoneSize.h : 1;
  const view = (small ? !phoneSize && latest('phone') : latest('view')) || { x: 0, y: 0, w: small ? size.h * phoneRatio : size.w };
  const s = width / view.w;
  const viewH = view.w / (small ? phoneRatio : ratio);
  const x = clamp(view.x, 0, size.w - view.w);
  const y = clamp(view.y, 0, Math.max(0, size.h - viewH));

  const usable = live && ended;
  return (
    <figure className="qs-demo" aria-label={label}>
      <div ref={box} className="qs-frame" style={{ '--ratio': ratio, '--ratio-phone': phoneRatio }} aria-hidden={usable ? undefined : true} inert={usable ? undefined : ''}>
        <div
          ref={world}
          key={run}
          className="qs-world tj-ui"
          data-ready={width ? '' : undefined}
          style={{ width: size.w, height: size.h, transform: `scale(${s}) translate(${-x}px, ${-y}px)` }}
        >
          <Screen {...props} />
          <div className="qs-cursor" data-on={cursor.on || undefined} data-press={cursor.press || undefined} style={{ transform: `translate(${cursor.x}px, ${cursor.y}px) scale(${Math.max(1, 0.85 / (s || 1))})` }}>
            {cursor.carry && <b className="qs-carry">{cursor.carry}</b>}
            <svg width="26" height="26" viewBox="0 0 26 26" fill="none">
              <path d="M6 3.2v17.1l4.5-4.1 2.9 6.6 3.1-1.4-2.9-6.4h6.2L6 3.2Z" fill="#111117" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
            </svg>
          </div>
        </div>
      </div>
      <figcaption>
        <span aria-hidden="true">{latest('say')}</span>
        <span className="tj-sr">{[...new Set(steps.map((p) => p.say).filter(Boolean))].join(' ')}</span>
        <button type="button" onClick={replay} data-on={ended || undefined} aria-label={`Replay: ${label}`}>
          <RotateCcw size={14} aria-hidden="true" /> Replay
        </button>
      </figcaption>
    </figure>
  );
}
