import React from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';

/**
 * The line under a scene: what it shows now, and Replay (or Pause and Play, for a
 * scene that loops). Screen readers get every line at once.
 */
export default function Caption({ text, lines, label, ended, onReplay, playing, onToggle }) {
  return (
    <figcaption className="po-cap">
      <span aria-hidden="true">{text}</span>
      <span className="po-sr">{lines.join(' ')}</span>
      {onToggle && (
        <button type="button" onClick={onToggle} aria-label={`${playing ? 'Pause' : 'Play'}: ${label}`}>
          {playing ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />} {playing ? 'Pause' : 'Play'}
        </button>
      )}
      {!onToggle && onReplay && (
        <button type="button" onClick={onReplay} data-on={ended || undefined} aria-label={`Replay: ${label}`}>
          <RotateCcw size={14} aria-hidden="true" /> Replay
        </button>
      )}
    </figcaption>
  );
}
