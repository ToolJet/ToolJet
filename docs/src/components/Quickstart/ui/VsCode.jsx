import React from 'react';
import { Files, GitBranch, Search, X } from 'lucide-react';
import Art from './art';
import { CODE, columnsLine, highlight } from './Editor';

/** The React app's code, open in the reader's own editor. A picture, not a control. */
export default function VsCode() {
  return (
    <div className="vs" aria-hidden="true">
      <div className="vs__bar"><i /><i /><i /><span>support-desk</span></div>
      <div className="vs__rail"><Files size={16} data-on="" /><Search size={16} /><GitBranch size={16} /></div>
      <div className="vs__tab"><span><Art name="vscode" size={12} /> Tickets.tsx <X size={11} /></span></div>
      <div className="vs__code">
        {CODE.map((line, i) => (
          <div key={`${i}-${line}`} data-now={line === 'COLUMNS' || undefined}><span>{i + 1}</span><code>{highlight(line === 'COLUMNS' ? columnsLine(true) : line)}</code></div>
        ))}
      </div>
      <div className="vs__foot"><GitBranch size={11} /> main <span>TypeScript JSX</span></div>
    </div>
  );
}
