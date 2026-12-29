import React from 'react';
import {
  Blocks, BookOpen, Box, ChevronDown, DatabaseZap, EllipsisVertical, Files, History, Monitor, Moon, Network,
  Search, Settings, Smartphone, Variable, X,
} from 'lucide-react';
import Art from './art';
import Chat from './Chat';
import { Foot, Header, ShareDialog, VersionMenu } from './Editor';
import { Typed } from './kit';
import InboxApp from './InboxApp';

const PARTS = [
  ['button', 'Button'], ['table', 'Table'], ['form', 'Form'], ['textInput', 'Text Input'], ['datePicker', 'Date Time Picker'], ['text', 'Text'],
];

const Rail = ({ panel, chat }) => (
  <div className="u-rail">
    <span data-on={chat || undefined}><Art name="ai" size={17} /></span>
    <span><Files size={16} /></span>
    <span data-qs="add" data-on={panel || undefined}><Blocks size={16} /></span>
    <span><DatabaseZap size={16} /></span>
    <span><Variable size={16} /></span>
    <span><Box size={16} /></span>
    <s />
    <span><Search size={16} /></span>
    <span><Network size={16} /></span>
    <span><History size={16} /></span>
    <span><Settings size={16} /></span>
    <div className="u-rail__foot"><i>MC</i><Moon size={16} /></div>
  </div>
);

const Components = () => (
  <div className="u-parts">
    <div className="u-panelhead"><b>Components</b><X size={14} /></div>
    <div className="u-parts__tabs"><span data-on>ToolJet UI 1.0 <ChevronDown size={13} /></span><span>Modules</span></div>
    <div className="u-field"><Search size={13} /> Search components</div>
    <h6>Commonly used <ChevronDown size={12} /></h6>
    <div className="u-parts__grid">
      {PARTS.map(([id, name]) => <span key={id} data-qs={`part-${id}`}><i><Art name={id} size={24} /></i>{name}</span>)}
    </div>
  </div>
);

const Section = ({ title, children }) => <section><h6>{title} <ChevronDown size={12} /></h6>{children}</section>;
const Toggle = ({ on, children }) => <div className="u-toggle">{children} <i data-on={on || undefined} /></div>;

function Properties({ label }) {
  return (
    <div className="u-props">
      <div className="u-props__head"><b>newTicketButton</b><BookOpen size={16} /><EllipsisVertical size={16} /><X size={16} /></div>
      <div className="u-props__tabs"><span data-on>Properties</span><span>Styles</span></div>
      <div className="u-props__lib">ToolJet UI 1.0 · Button</div>
      <Section title="Data">
        <small>Label</small>
        <div className="u-input" data-qs="label" data-on={label || undefined}>{label ? <Typed text={label} speed={60} /> : 'Button'}</div>
      </Section>
      <Section title="Additional actions">
        <Toggle>Loading state</Toggle>
        <Toggle on>Visibility</Toggle>
        <Toggle>Disable</Toggle>
      </Section>
    </div>
  );
}

/**
 * The Visual Builder editor, drawn from its props:
 * env (0-2), menu, released, share: as in the React Builder editor.
 * chat: stage of the AI chat, when it is open. built: how much of the app exists.
 * panel: the components panel is open. picked: button, when it is selected. button: null before the button is dropped, then its label.
 */
export default function VisualEditor({ env = 0, menu, released, share, chat, built, panel, picked, button = null }) {
  const left = 54 + (chat ? 400 : 0) + (panel ? 350 : 0);
  return (
    <div className="u-screen u-editor u-editor--visual">
      <Header env={env} badge="Visual builder">
        <span className="u-device" data-on><Monitor size={16} /></span>
        <span className="u-device"><Smartphone size={16} /></span>
      </Header>
      <Rail panel={panel} chat={Boolean(chat)} />
      {chat && <Chat stage={chat} />}
      {panel && <Components />}
      <div className="u-canvas u-canvas--visual" style={{ left, right: picked ? 300 : 0 }}>
        <div><InboxApp picked={picked} button={button} built={built} /></div>
      </div>
      {picked && <Properties label={button === 'Button' ? null : button} />}
      <Foot />
      {menu && <VersionMenu env={env} released={released} />}
      {share && <ShareDialog />}
    </div>
  );
}
