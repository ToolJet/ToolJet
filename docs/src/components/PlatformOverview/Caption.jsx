import React from 'react';

/**
 * The line under a scene: what it shows now, and a bar per step that fills while
 * the step plays. Screen readers get every line at once.
 */
export default function Caption({ text, lines, meter }) {
  return (
    <figcaption className="po-cap">
      <span className="po-cap__text" aria-hidden="true">{text}</span>
      <span className="po-sr">{lines.join(' ')}</span>
      {meter && (
        <span className="po-cap__meter" data-paused={meter.paused || undefined} aria-hidden="true">
          <small>Paused</small>
          {lines.map((line, i) => (
            <i key={line} data-done={i < meter.step || undefined}>
              {i === meter.step && (
                <b key={meter.step} style={{ animationDuration: `${meter.ms}ms`, animationPlayState: meter.running ? 'running' : 'paused' }} />
              )}
            </i>
          ))}
        </span>
      )}
    </figcaption>
  );
}
