import React from 'react';
import { ArrowUp, ArrowUpRight, Check, ChevronDown, ChevronRight, Folder, LoaderCircle, PanelLeft, Plus, Search, SquarePen } from 'lucide-react';
import Art from './art';
import { Typed } from './kit';
import { APP, CALLS, EDITOR_URL, PROMPT } from '../data';

const SESSIONS = ['Invoice export fixes', 'Weekly ticket report', 'Update onboarding emails'];

/**
 * The Claude Code desktop app, building the app through ToolJet MCP.
 * typed, sent, done: how far the conversation is. calls: tool calls so far.
 */
export default function ClaudeCode({ typed, sent, done, calls = 0, href }) {
  return (
    <div className="u-screen cc">
      <div className="cc__side">
        <div className="cc__lights"><i /><i /><i /><PanelLeft size={16} /></div>
        <div className="cc__modes"><span>Chat</span><span>Cowork</span><span data-on>Code</span></div>
        <p><SquarePen size={15} /> New session</p>
        <p><Search size={15} /> Search</p>
        <small>Recents</small>
        {sent && <p data-on><i data-busy={!done || undefined} /> {APP} app</p>}
        {SESSIONS.map((s) => <p key={s}><i /> {s}</p>)}
        <div className="cc__user"><b>M</b> Maya Chen</div>
      </div>
      <div className="cc__main">
        <div className="cc__bar">{sent ? <>{APP} app <ChevronDown size={14} /></> : 'New session'}</div>
        {sent ? (
          <div className="cc__log">
            <p className="cc__ask">{PROMPT.react}</p>
            <p>I’ll build it with ToolJet: first the data, then the screen.</p>
            <div className="cc__calls">
              <div className="cc__server">
                <Art name="logo" size={20} /> <b>ToolJet MCP</b>
                <span>{done ? `${CALLS.length} steps` : 'Working'}</span>
              </div>
              {CALLS.slice(0, calls).map(([tool, text], i) => {
                const busy = i === calls - 1 && !done;
                return (
                  <div className="cc__call" key={tool} data-busy={busy || undefined}>
                    {busy ? <LoaderCircle size={15} /> : <Check size={15} strokeWidth={2.4} />}
                    <span>{text}</span><code>{tool}</code><ChevronRight size={14} />
                  </div>
                );
              })}
            </div>
            {done && (
              <div className="cc__done">
                <p><b>{APP} is ready.</b> It has your tickets, a volume chart, search and filters.</p>
                <a href={href}>{EDITOR_URL} <ArrowUpRight size={15} /></a>
              </div>
            )}
          </div>
        ) : <div className="cc__hello"><Art name="claude" size={30} /> What should we build?</div>}
        <div className="cc__compose" data-new={!sent || undefined}>
          <p>{typed && !sent ? <Typed text={PROMPT.react} /> : <em>{sent ? 'Reply' : 'Describe a task or ask a question'}</em>}</p>
          <div>
            <Plus size={17} />
            <span><Folder size={14} /> support-desk</span>
            <i data-qs="send" data-on={(typed && !sent) || undefined}><ArrowUp size={16} strokeWidth={2.4} /></i>
          </div>
        </div>
      </div>
    </div>
  );
}
