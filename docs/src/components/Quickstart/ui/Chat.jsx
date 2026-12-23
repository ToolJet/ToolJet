import React from 'react';
import { Check, ChevronDown, ChevronRight, CornerDownLeft, Paperclip, Sparkles, Square, TextQuote, X } from 'lucide-react';
import { APP, PROMPT } from '../data';

const STAGES = {
  data: ['Understanding your data', '0:25', ['Planning the build', 'Reading your table structure']],
  build: ['Building your app', '0:58', ['Planning the build', 'Reading your table structure', 'Adding the listTickets query', 'Placing the queue and the conversation']],
  check: ['Checking your app', '1:16', ['Adding the listTickets query', 'Placing the queue and the conversation', 'Checking that everything works']],
};
const ORDER = Object.keys(STAGES);

/** The AI chat beside the canvas. stage: data, build, check or done. */
export default function Chat({ stage }) {
  const busy = STAGES[stage];
  return (
    <div className="u-chat">
      <div className="u-panelhead"><TextQuote size={16} color="#6a727c" /><b>{PROMPT.visual}</b><X size={14} /></div>
      <div className="u-chat__body">
        <p className="u-ask">{PROMPT.visual}</p>
        {busy ? (
          <div className="u-progress">
            <p>Got it, building {APP} with a ticket queue, conversations, search and owner filters.</p>
            <div className="u-progress__title"><b>{busy[0]}</b><span>{busy[1]}</span></div>
            <div className="u-stages">
              {['Data', 'Build', 'Check'].map((s, i) => <span key={s} data-on={i <= ORDER.indexOf(stage) || undefined}>{s}</span>)}
            </div>
            <ol>{busy[2].map((r, i) => <li key={r} data-now={i === busy[2].length - 1 || undefined}>{r}</li>)}</ol>
          </div>
        ) : (
          <div className="u-summary">
            <p className="u-applied"><Check size={16} color="#1e823b" /> Changes applied in 1:24 · 9 steps <ChevronRight size={14} /></p>
            <b>What I built</b>
            <ul>
              <li>A ticket queue beside the selected conversation.</li>
              <li>Search, owner filters and replies.</li>
              <li>The listTickets query, on your tickets table.</li>
            </ul>
            <b>What you could do next</b>
            <ol>
              <li>Add a button that creates a ticket.</li>
              <li>Add a chart of the ticket volume.</li>
            </ol>
          </div>
        )}
      </div>
      <div className="u-compose">
        <p>{busy ? 'ToolJet is building. Stop it to change course.' : 'Reply with a number, ask for a change, or type @ to mention'}</p>
        <div>
          <span className="u-chip u-chip--soft"><Sparkles size={14} color="#4368e3" /> Auto <ChevronDown size={13} /></span>
          <Paperclip size={15} color="#6a727c" />
          <i data-busy={busy ? '' : undefined}>{busy ? <Square size={9} fill="#fff" /> : <CornerDownLeft size={14} />}</i>
        </div>
      </div>
    </div>
  );
}
