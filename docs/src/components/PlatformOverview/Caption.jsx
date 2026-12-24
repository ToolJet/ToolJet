import React from 'react';

/** The line under a scene: what it shows now. Screen readers get every line at once. */
export default function Caption({ text, lines }) {
  return (
    <figcaption className="po-cap">
      <span aria-hidden="true">{text}</span>
      <span className="po-sr">{lines.join(' ')}</span>
    </figcaption>
  );
}
