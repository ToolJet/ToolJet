import React from 'react';
import { RotateCcw } from 'lucide-react';

/** The line under a scene: what it shows now, and Replay. Screen readers get every line at once. */
export default function Caption({ text, lines, label, ended, onReplay }) {
  return (
    <figcaption className="po-cap">
      <span aria-hidden="true">{text}</span>
      <span className="po-sr">{lines.join(' ')}</span>
      {onReplay && (
        <button type="button" onClick={onReplay} data-on={ended || undefined} aria-label={`Replay: ${label}`}>
          <RotateCcw size={14} aria-hidden="true" /> Replay
        </button>
      )}
    </figcaption>
  );
}
