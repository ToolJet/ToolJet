import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

/** Text that types itself when it appears. Readers who prefer less motion get it at once. */
export function Typed({ text, speed = 14 }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setCount(text.length);
      return undefined;
    }
    const id = setInterval(() => setCount((c) => Math.min(c + 1, text.length)), speed);
    return () => clearInterval(id);
  }, [text, speed]);
  return (
    <>
      {text.slice(0, count)}
      {count < text.length && <span className="u-caret" />}
    </>
  );
}

export function Dialog({ title, children, footer, width, className = '' }) {
  return (
    <div className="u-overlay">
      <div className={`u-dialog ${className}`} style={{ width }} data-qs="dialog">
        <div className="u-dialog__head"><span>{title}</span><X size={18} /></div>
        <div className="u-dialog__body">{children}</div>
        <div className="u-dialog__foot">{footer}</div>
      </div>
    </div>
  );
}
