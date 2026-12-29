import React from 'react';
import { Check, ChevronDown, Code, LayoutGrid, Paperclip, Sparkles, Terminal } from 'lucide-react';
import Art from './art';
import { Typed } from './kit';
import VisualEditor from './VisualEditor';
import { PROMPT } from '../data';

const NAV = ['home', 'apps', 'modules', 'database', 'sources', 'workspace'];
const FOOT = ['bell', 'moon', 'gear'];
const MODES = [
  ['visual', 'Visual builder', 'Drag and drop, edit on the canvas', LayoutGrid],
  ['react', 'React builder', 'A React app the AI writes; edit the code anywhere', Code],
];
const AGENTS = [['claude', 'Claude Code'], ['codex', 'Codex'], ['grok', 'Grok Build'], ['others', 'Others']];

/**
 * ToolJet's Home page, where ToolJet AI takes the prompt.
 * typed: the prompt is in. choosing: the builder menu is open. mode: the chosen builder.
 * sent: the editor has opened and the build has started.
 */
export default function Home({ typed, choosing, mode = 'react', sent }) {
  if (sent) return <VisualEditor chat="data" built={0} />;
  const [, name, , Icon] = MODES.find(([id]) => id === mode);
  return (
    <div className="u-screen">
      <div className="u-nav">
        <Art name="logo" size={26} />
        <div className="u-nav__top">{NAV.map((n) => <span key={n} data-active={n === 'home' || undefined}><Art name={n} size={n === 'modules' ? 18 : 25} /></span>)}</div>
        <div className="u-nav__foot">{FOOT.map((n) => <span key={n}><Art name={n} size={n === 'moon' ? 19 : 25} /></span>)}</div>
      </div>
      <div className="u-topbar">Home</div>
      <div className="u-home__grid u-home__grid--a"><i /><i /><i /></div>
      <div className="u-home__grid u-home__grid--b"><i /></div>
      <div className="u-home__main">
        <Art name="ai" size={26} />
        <p className="u-home__title">What do you want to build today?</p>
        <div className="u-prompt" data-active={typed || undefined}>
          <div className="u-prompt__text" data-qs="prompt">
            {typed ? <Typed text={PROMPT.visual} speed={20} /> : <em>Build an app to track support tickets <kbd>⇥&nbsp; Tab</kbd></em>}
          </div>
          <div className="u-prompt__bar">
            <span className="u-chip"><Sparkles size={14} color="#4368e3" /> Auto <ChevronDown size={13} /></span>
            <span className="u-chip" data-qs="mode"><Icon size={16} color="#acb2b9" /> {name} <ChevronDown size={15} /></span>
            <Paperclip size={16} color="#6a727c" />
            {typed && <span className="u-send" data-qs="send">⌘ <b>↵</b></span>}
          </div>
          {choosing && (
            <div className="u-modes">
              {MODES.map(([id, title, text, ModeIcon]) => (
                <span key={id} data-qs={`mode-${id}`} data-on={id === mode || undefined}>
                  <ModeIcon size={16} color="#889099" />
                  <span><b>{title}</b><small>{text}</small></span>
                  {id === mode && <Check size={16} color="#4368e3" />}
                </span>
              ))}
            </div>
          )}
        </div>
        <p className="u-or"><span>OR USE TOOLJET WITH YOUR CODING AGENT</span></p>
        <div className="u-agents">
          {AGENTS.map(([id, agent]) => (
            <div key={id}>
              {id === 'others' ? <Terminal size={20} /> : <Art name={id} size={20} />}
              <b>{agent}</b>
              <span>{id === 'others' ? 'Connect to any preferred coding tool via MCP' : `Install the plugin to build ToolJet apps from ${agent}`}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="u-wsbar"><span>Northwind <ChevronDown size={18} color="#c1c8cd" /></span></div>
    </div>
  );
}
