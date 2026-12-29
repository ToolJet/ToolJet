import React, { useEffect, useRef, useState } from 'react';

/* The numbered sections of the page, in order. Ids match the headings. */
export const STAGES = [
  ['build', 'Build'],
  ['connect', 'Connect data'],
  ['automate', 'Automate'],
  ['release', 'Release'],
  ['control', 'Control access'],
];

/**
 * Stays at the top while the numbered sections are read, and marks where the reader is.
 * `stages` lists [heading id, label] in order; past the heading `end`, every stage is done.
 */
export default function StageNav({ stages = STAGES, end = 'next-steps', label = 'Stages on this page' }) {
  const [active, setActive] = useState(-1);
  const list = useRef(null);

  // On narrow screens the list scrolls sideways: keep the current stage in sight.
  useEffect(() => {
    const ol = list.current;
    const item = ol?.children[active];
    if (!item || ol.scrollWidth <= ol.clientWidth) return;
    ol.scrollTo({ left: item.offsetLeft - (ol.clientWidth - item.offsetWidth) / 2, behavior: 'smooth' });
  }, [active]);

  useEffect(() => {
    const update = () => {
      const line = window.innerHeight * 0.35;
      let current = -1;
      stages.forEach(([id], i) => {
        const heading = document.getElementById(id);
        if (heading && heading.getBoundingClientRect().top < line) current = i;
      });
      const last = document.getElementById(end);
      if (last && last.getBoundingClientRect().top < line) current = stages.length;
      setActive(current);
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [stages, end]);

  return (
    <nav className="po-stages" aria-label={label}>
      <ol ref={list}>
        {stages.map(([id, name], i) => (
          <li key={id}>
            <a href={`#${id}`} aria-current={i === active ? 'step' : undefined} data-done={i < active || undefined}>
              <b>{i + 1}</b>
              <span>{name}</span>
            </a>
            {i < stages.length - 1 && <i className="po-stages__line" data-done={i < active || undefined} aria-hidden="true" />}
          </li>
        ))}
      </ol>
    </nav>
  );
}
