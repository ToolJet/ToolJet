import React from 'react';

/** The line under the map: what the part pointed at does. Screen readers get every line at once. */
export default function Caption({ text, lines }) {
  return (
    <figcaption className="po-cap">
      <span className="po-cap__text" aria-hidden="true">{text}</span>
      <span className="po-sr">{lines.join(' ')}</span>
    </figcaption>
  );
}
