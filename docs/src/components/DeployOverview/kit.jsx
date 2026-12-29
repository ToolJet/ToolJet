import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';

/* Pieces the Deployment section's builders share. */

/** A code block with a copy button, for the lines a builder produces. */
export function Output({ label, text, lang = 'env', children }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = () => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    }).catch(() => {});
  };
  return (
    <div className="dp-out">
      <div className="dp-out__bar">
        <span>{label}</span>
        {children}
        <button type="button" className="dp-cmd__copy" onClick={copy} aria-label={`Copy ${label}`}>
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="dp-out__code" data-lang={lang}>{text}</pre>
    </div>
  );
}

/** A labelled input, with an optional hint beside the label. `span` sets its columns in a grid. */
export function Field({ label, hint, bad, span, children }) {
  return (
    <label className="dp-field-row" style={span ? { gridColumn: `span ${span}` } : undefined}>
      <span className="dp-field-row__label">{label}{hint && <small data-bad={bad || undefined}>{hint}</small>}</span>
      {children}
    </label>
  );
}
