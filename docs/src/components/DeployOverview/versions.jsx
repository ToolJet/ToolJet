import React, { useState } from 'react';

/* Deployment Version: how a ToolJet image tag is put together. */

const IMAGE = ['image', 'tooljet/tooljet', 'Image', 'The ToolJet image on Docker Hub. Every version of ToolJet is a tag of this one image.'];

const TAGS = [
  {
    id: 'version',
    label: 'A version tag',
    parts: [
      IMAGE,
      ['line', 'v4.0', 'LTS line', 'The LTS line. A new line starts every 3 to 5 months, and each one is supported for at least 18 months.'],
      ['patch', '.6', 'Patch', 'The patch number. It goes up with every release in the line, so v4.0.17 is newer than v4.0.6.'],
      ['lts', '-lts', 'LTS', 'Marks a Long-Term Support release. Tags from v3.5 and earlier end in -ee-lts instead.'],
    ],
    say: 'A version tag names one release, so ToolJet changes only when you change the tag.',
  },
  {
    id: 'moving',
    label: 'ee-lts-latest',
    parts: [
      IMAGE,
      ['latest', 'ee-lts-latest', 'Moving tag', 'A moving tag: the image behind it changes over time, so pulling it again later can give you a different version.'],
    ],
    say: 'With ee-lts-latest, you get whichever release the tag points to when you pull. Use a version tag when you want to choose when to upgrade.',
  },
];

const ALL = [...new Set(TAGS.flatMap((tag) => [tag.say, ...tag.parts.map((part) => part[3])]))];

/**
 * A Docker tag, taken apart. Pointing at a part of the tag explains it underneath,
 * and the two tabs compare a version tag with the moving ee-lts-latest tag.
 */
export function TagAnatomy() {
  const [tab, setTab] = useState(0);
  const [hover, setHover] = useState(null);
  const tag = TAGS[tab];
  const part = tag.parts.find(([id]) => id === hover);
  const point = (id) => ({ onPointerEnter: () => setHover(id), onPointerLeave: () => setHover(null), onFocus: () => setHover(id), onBlur: () => setHover(null) });

  return (
    <figure className="dp-tag">
      <div className="dp-tag__tabs" role="tablist" aria-label="Kinds of tag">
        {TAGS.map((t, i) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === i} onClick={() => { setTab(i); setHover(null); }}>{t.label}</button>
        ))}
      </div>
      <div className="dp-tag__stage">
        <div className="dp-tag__name" data-hover={hover || undefined}>
          {tag.parts.map(([id, text, label], i) => (
            <React.Fragment key={id}>
              {i === 1 && <span className="dp-tag__colon">:</span>}
              <span className="dp-tag__part" data-part={id} data-on={hover === id || undefined} data-dim={(hover && hover !== id) || undefined} tabIndex={0} {...point(id)}>
                <code>{text}</code>
                <small>{label}</small>
              </span>
            </React.Fragment>
          ))}
        </div>
      </div>
      <figcaption className="dp-tag__say">
        {/* Every line is laid out in the same cell, so the caption keeps its height as it changes. */}
        {ALL.map((line) => <span key={line} aria-hidden={line !== (part ? part[3] : tag.say)} data-on={line === (part ? part[3] : tag.say) || undefined}>{line}</span>)}
      </figcaption>
    </figure>
  );
}
