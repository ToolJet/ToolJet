import React, { useEffect, useRef, useState } from 'react';
import { useInView } from 'motion/react';

const SCREEN = { w: 1280, h: 760 };
const PHONE = '(max-width: 640px)';
const TRAVEL = 620; // cursor on its way to a target, ms
const PRESS = 150;
const END = 3200; // how long the last step stays before the demo starts again, ms
const START = { x: SCREEN.w / 2, y: SCREEN.h * 0.7 };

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

/** What happens during step `i`, in ms from its start: [time, what, argument]. The last entry ends the step. */
function timeline(steps, i) {
  const last = steps.length - 1;
  if (i === last) return [[steps[i].hold ?? END, 'loop']];
  const { hold = 900 } = steps[i];
  const { click, drag } = steps[i + 1];
  if (!click) return [[hold, 'next']];
  const out = [[hold, 'move', click], [hold + TRAVEL, 'press']];
  let end = hold + TRAVEL + PRESS;
  if (drag) {
    out.push([end, 'carry', drag]);
    end += TRAVEL + PRESS;
  }
  out.push([end, 'next']);
  return out;
}

/* Captions group the steps: one bar per caption, as long as its steps together. */
function captions(steps) {
  const groups = [];
  steps.forEach((s, i) => {
    if (s.say || !groups.length) groups.push({ first: i, ms: 0 });
    const t = timeline(steps, i);
    groups[groups.length - 1].ms += t[t.length - 1][0];
  });
  return groups;
}

/**
 * Demo: a product screen that plays its steps in a loop.
 *
 * Playback starts when the demo scrolls into view and stops while it is off
 * screen. It pauses while keyboard focus is inside it, and resumes where it
 * stopped. With `pauseOnHover` it also pauses while the reader moves the pointer
 * over it; a `live` demo always does on its last step, so its link stays put
 * while the reader goes to select it. Readers who prefer less motion get the
 * last step, with no playback.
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
export default function Demo({ label, steps, screen: Screen, screenProps, phoneSize, live, pauseOnHover }) {
  const box = useRef(null);
  const world = useRef(null);
  const last = steps.length - 1;
  const visible = useInView(box, { amount: 0.4 });
  const [{ width, small }, setSize] = useState({ width: 0, small: false });
  const [step, setStep] = useState(0);
  const [run, setRun] = useState(0); // each loop draws the screen afresh
  const [still, setStill] = useState(false);
  const [pointer, setPointer] = useState(false);
  const [focus, setFocus] = useState(false);
  const [cursor, setCursor] = useState(START);
  const spent = useRef(null); // { key, ms }: time already played in a step when it paused

  useEffect(() => {
    const size = new ResizeObserver(([e]) => setSize({ width: e.contentRect.width, small: window.matchMedia(PHONE).matches }));
    size.observe(box.current);
    return () => size.disconnect();
  }, []);

  useEffect(() => {
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setStill(true);
    setStep(last);
  }, [last]);

  useEffect(() => {
    if (!visible) setPointer(false);
  }, [visible]);

  const size = small && phoneSize ? phoneSize : SCREEN;
  const held = (pointer && (pauseOnHover || (live && step === last))) || focus;
  const running = visible && !still && !held;

  useEffect(() => {
    if (!running) return undefined;
    const key = `${run}:${step}`;
    const done = spent.current?.key === key ? spent.current.ms : 0;
    const start = Date.now();
    spent.current = null;
    const fire = (what, arg) => {
      if (what === 'move') setCursor((c) => ({ ...c, ...locate(world.current, size, arg), on: true, press: false }));
      if (what === 'press') setCursor((c) => ({ ...c, press: true }));
      if (what === 'carry') setCursor((c) => ({ ...c, ...locate(world.current, size, arg.to), press: false, carry: arg.label }));
      if (what === 'next') {
        setCursor((c) => ({ ...c, on: c.on && step + 1 < last, press: false, carry: null }));
        setStep(step + 1);
      }
      if (what === 'loop') {
        setCursor(START);
        setStep(0);
        setRun((n) => n + 1);
      }
    };
    const timers = timeline(steps, step).filter(([t]) => t > done).map(([t, what, arg]) => setTimeout(() => fire(what, arg), t - done));
    return () => {
      timers.forEach(clearTimeout);
      spent.current = { key, ms: done + Date.now() - start };
    };
  }, [running, run, step, steps, last, size]);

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

  const groups = captions(steps);
  const group = groups.reduce((found, g, i) => (g.first <= step ? i : found), 0);

  const usable = live && ended;
  return (
    <figure
      className="qs-demo"
      aria-label={label}
      onPointerMove={(e) => e.pointerType !== 'touch' && !pointer && setPointer(true)}
      onPointerLeave={() => setPointer(false)}
      onFocus={(e) => e.target.matches(':focus-visible') && setFocus(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocus(false)}
    >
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
        {!still && (
          // One bar per caption: done bars are full, the current one fills while it plays and stops when the demo pauses.
          <span className="qs-meter" data-paused={(visible && held) || undefined} aria-hidden="true">
            <small>Paused</small>
            {groups.map((g, i) => (
              <i key={g.first} data-done={i < group || undefined}>
                {i === group && <b key={`${run}:${i}`} style={{ animationDuration: `${g.ms}ms`, animationPlayState: running ? 'running' : 'paused' }} />}
              </i>
            ))}
          </span>
        )}
      </figcaption>
    </figure>
  );
}
