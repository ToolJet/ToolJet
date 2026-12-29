import React, { useEffect, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

const KEY = 'tj-quickstart-builder';
const BUILDERS = [
  ['react', 'React Builder', 'For technical users'],
  ['visual', 'Visual Builder', 'For business users'],
];

/* One choice for the whole page. */
let chosen = 'react';
const listeners = new Set();
const subscribe = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const choose = (id) => {
  chosen = id;
  listeners.forEach((fn) => fn());
};
const useBuilder = () => useSyncExternalStore(subscribe, () => chosen, () => 'react');

/** Switches the page between the two builders. Remembered, and linkable with ?builder=visual. */
export function BuilderSwitch() {
  const builder = useBuilder();
  useEffect(() => {
    let id = new URLSearchParams(window.location.search).get('builder');
    try {
      id = id || localStorage.getItem(KEY);
    } catch { /* storage is off */ }
    if (BUILDERS.some(([b]) => b === id)) choose(id);
  }, []);

  const pick = (id) => {
    // The two versions differ in length: keep the section being read where it is.
    const heading = [...document.querySelectorAll('article h2')].filter((h) => h.getBoundingClientRect().top < window.innerHeight / 2).pop();
    const before = heading?.getBoundingClientRect().top;
    flushSync(() => choose(id));
    if (heading) window.scrollBy({ top: heading.getBoundingClientRect().top - before, behavior: 'instant' });
    try {
      localStorage.setItem(KEY, id);
    } catch { /* storage is off */ }
  };

  return (
    <div className="qs-switch" role="group" aria-label="Builder">
      {BUILDERS.map(([id, name, who]) => (
        <button type="button" key={id} aria-pressed={id === builder} onClick={() => pick(id)}>
          <strong>{name}</strong>
          <span>{who}</span>
        </button>
      ))}
    </div>
  );
}

/** Content for one builder. The other one stays in the page, hidden, so search can find it. */
export const For = ({ builder, children }) => <div hidden={useBuilder() !== builder}>{children}</div>;
