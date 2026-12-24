import React from 'react';
import {
  ArrowDownToLine, BookOpen, Bot, Check, ChevronDown, ChevronRight, ChevronUp, Cloud, DatabaseZap, EllipsisVertical, Files, GitFork, Info,
  Layers, ListFilter, LoaderCircle, Lock, LockOpen, Maximize, Monitor, Network, PanelBottomClose, Play, Plus, Search,
  Settings, Smartphone, UserCog, Users, Variable, X, Zap, ZoomIn, ZoomOut, FolderLock, Box, Blocks, History,
} from 'lucide-react';
import Art from '../Quickstart/ui/art';
import Editor, { Foot, Header } from '../Quickstart/ui/Editor';
import VisualEditor from '../Quickstart/ui/VisualEditor';
import InboxApp from '../Quickstart/ui/InboxApp';
import Source from './sources';

/*
 * Product screens for the platform overview, drawn at 1280 × 760 like the
 * Quickstart's. They use the Quickstart's kit (tooljet.css), so they follow
 * the docs into dark mode with it. Layouts follow the v4 screenshots in the docs:
 * query-panel-v2.png, the workflow execution screenshots and the Groups pages.
 */

/* ---------- 1. Build: Visual Builder, then React Builder ---------- */

export function BuildScreen({ builder = 'visual', ...props }) {
  return builder === 'react' ? <Editor {...props} /> : <VisualEditor built={3} {...props} />;
}

/* ---------- 2. Connect data: the query panel ---------- */

const QUERIES = [
  { name: 'getOpenTickets', source: 'postgresql', ds: 'support_db' },
  { name: 'fetchTickets', source: 'restapi', ds: 'helpdesk_api' },
  { name: 'readTicketSheet', source: 'googlesheets', ds: 'support_sheets' },
  { name: 'listTickets', source: 'tooljetdb', ds: 'ToolJet Database' },
];

const SQL = [
  [['k', 'SELECT'], ['t', ' customer'], ['p', ','], ['t', ' issue'], ['p', ','], ['t', ' status'], ['p', ','], ['t', ' created_at']],
  [['k', 'FROM'], ['t', ' tickets']],
  [['k', 'WHERE'], ['t', ' status '], ['v', '<>'], ['s', " 'Resolved'"]],
  [['k', 'ORDER BY'], ['t', ' created_at '], ['k', 'DESC'], ['p', ';']],
];

const Field = ({ label, children, end }) => (
  <section className="pq-field">
    <small>{label}</small>
    <div className="pq-field__row">{children}{end}</div>
  </section>
);
const Select = ({ children, wide }) => <span className="pq-select" data-wide={wide || undefined}>{children}<ChevronDown size={14} /></span>;
const EditSource = () => <span className="pq-btn pq-btn--edit">Edit datasource</span>;

function QuerySetup({ query }) {
  const q = QUERIES[query];
  const source = <Field label="Source" end={q.source !== 'tooljetdb' && <EditSource />}><Select wide>{q.ds}</Select></Field>;
  if (q.source === 'postgresql') {
    return (
      <>
        <Field label="Parameters"><span className="pq-btn"><Plus size={13} /> Add</span></Field>
        {source}
        <Field label="Mode"><Select wide>SQL mode</Select></Field>
        <section className="pq-field">
          <small>Code</small>
          <div className="pq-code">
            {SQL.map((line, i) => (
              // eslint-disable-next-line react/no-array-index-key
              <div key={i}><span>{i + 1}</span><code>{line.map(([k, t], j) => <i key={j} className={`k-${k}`}>{t}</i>)}</code></div>
            ))}
          </div>
        </section>
      </>
    );
  }
  if (q.source === 'restapi') {
    return (
      <>
        {source}
        <Field label="Request"><span className="pq-select pq-select--method">GET <ChevronDown size={14} /></span><span className="pq-input">https://api.example.com/v1/tickets</span></Field>
        <div className="pq-subtabs"><span data-on>Params</span><span>Headers</span><span>Body</span></div>
        <div className="pq-pairs">
          {[['status', 'open'], ['per_page', '50'], ['sort', '-created_at']].map(([k, v]) => <div key={k}><span>{k}</span><span>{v}</span></div>)}
        </div>
      </>
    );
  }
  if (q.source === 'googlesheets') {
    return (
      <>
        {source}
        <Field label="Operation"><Select wide>Read data from a spreadsheet</Select></Field>
        <Field label="Spreadsheet ID"><span className="pq-input">1QxR7v8sT2kLm9Tickets2026</span></Field>
        <Field label="Range"><span className="pq-input">A1:F200</span></Field>
        <Field label="Sheet"><span className="pq-input">Tickets</span></Field>
      </>
    );
  }
  return (
    <>
      {source}
      <Field label="Table name"><Select wide>tickets</Select></Field>
      <Field label="Operation"><Select wide>List rows</Select></Field>
      <section className="pq-field">
        <small>Filter</small>
        <div className="pq-filter"><span className="pq-select">status<ChevronDown size={14} /></span><span className="pq-select">not equal<ChevronDown size={14} /></span><span className="pq-input">Resolved</span></div>
      </section>
      <section className="pq-field">
        <small>Sort</small>
        <div className="pq-filter"><span className="pq-select">created_at<ChevronDown size={14} /></span><span className="pq-select">Descending<ChevronDown size={14} /></span></div>
      </section>
      <Field label="Limit"><span className="pq-input">50</span></Field>
    </>
  );
}

const QueryRail = () => (
  <div className="u-rail">
    <span><Art name="ai" size={17} /></span>
    <span><Files size={16} /></span>
    <span><Blocks size={16} /></span>
    <span className="pq-rail-on" data-on><DatabaseZap size={16} /><small>Queries</small></span>
    <span><Variable size={16} /></span>
    <span><Box size={16} /></span>
    <s />
    <span><Search size={16} /></span>
    <span><Network size={16} /></span>
    <span><History size={16} /></span>
    <span><Settings size={16} /></span>
    <div className="u-rail__foot"><i>MC</i></div>
  </div>
);

/** query: the selected query, 0 to 3. */
export function QueryScreen({ query = 0 }) {
  const q = QUERIES[query];
  return (
    <div className="u-screen u-editor u-editor--visual">
      <Header env={0} badge="Visual builder">
        <span className="u-device" data-on><Monitor size={16} /></span>
        <span className="u-device"><Smartphone size={16} /></span>
      </Header>
      <QueryRail />
      <div className="pq-list">
        <div className="pq-list__head"><b>Queries</b><span className="pq-btn"><Plus size={14} /> Add</span><X size={16} /></div>
        <div className="pq-list__search"><span><Search size={14} /> Search queries</span><ListFilter size={16} /></div>
        <div className="pq-list__items">
          {QUERIES.map((item, i) => (
            <span key={item.name} data-qs={`query-${i}`} data-on={i === query || undefined}>
              <Source name={item.source} size={16} />
              {item.name}
              {i === query && <i><EllipsisVertical size={12} /></i>}
            </span>
          ))}
        </div>
      </div>
      <div className="u-canvas u-canvas--visual" style={{ left: 384, right: 440 }}><div><InboxApp built={3} /></div></div>
      <Foot />
      <div className="pq-editor">
        <div className="pq-editor__head"><b>{q.name}</b><BookOpen size={16} /><EllipsisVertical size={16} /><X size={16} /></div>
        <div className="pq-editor__tabs">
          <span data-on>Setup</span><span>Transformation</span><span>Settings</span>
          <i className="pq-run"><Play size={14} /></i>
          <span className="pq-btn">Preview</span>
        </div>
        <div className="pq-editor__body" key={query}><QuerySetup query={query} /></div>
        <div className="pq-editor__preview"><ChevronUp size={14} /> Preview</div>
      </div>
    </div>
  );
}

/* ---------- 3. Automate: the workflow editor and its logs ---------- */

const NODES = [
  { id: 'start', label: 'Start', x: 40, y: 172 },
  { id: 'get', label: 'getOverdueTickets', x: 268, y: 172 },
  { id: 'if', label: 'checkPriority', x: 496, y: 172, branch: true },
  { id: 'agent', label: 'draftReply', x: 760, y: 82 },
  { id: 'slack', label: 'notifySlack', x: 988, y: 82 },
  { id: 'resp', label: 'response1', x: 760, y: 262 },
];
const NODE_W = 180;
const NODE_H = 38;
const EDGES = [['start', 'get'], ['get', 'if'], ['if', 'agent', 'true'], ['agent', 'slack'], ['if', 'resp', 'false']];
const ORDER = ['start', 'get', 'if', 'agent', 'slack'];
const LOG = {
  start: ['startTrigger', 'Execution started'],
  get: ['getOverdueTickets', 'Execution succeeded'],
  if: ['checkPriority', 'If condition evaluated to true'],
  agent: ['draftReply', 'Execution succeeded'],
  slack: ['notifySlack', 'Execution succeeded'],
};
const at = Object.fromEntries(NODES.map((n) => [n.id, n]));

function NodeIcon({ id, size = 14 }) {
  if (id === 'start') return <i className="pw-tile" data-tone="start"><Zap size={size} fill="currentColor" /></i>;
  if (id === 'get') return <Source name="tooljetdb" size={size + 4} />;
  if (id === 'if') return <GitFork size={size + 2} className="pw-glyph" />;
  if (id === 'agent') return <Bot size={size + 2} className="pw-glyph" data-tone="agent" />;
  if (id === 'slack') return <Source name="slack" size={size + 4} />;
  return <i className="pw-tile" data-tone="start"><ArrowDownToLine size={size} /></i>;
}

function edgePath([from, to, out]) {
  const a = at[from];
  const b = at[to];
  const x1 = a.x + NODE_W + 8;
  const y1 = a.y + NODE_H / 2 + (out === 'true' ? -8 : out === 'false' ? 8 : 0);
  const x2 = b.x - 6;
  const y2 = b.y + NODE_H / 2;
  const c = Math.max(30, (x2 - x1) / 2);
  return `M${x1} ${y1}C${x1 + c} ${y1} ${x2 - c} ${y2} ${x2} ${y2}`;
}

const stamp = (s) => `[Thu Dec 24 2026 09:00:0${s} GMT+0000]`;

/** stage: 0 before the run, 1 to 5 while each node runs, 6 when the run is complete. */
export function WorkflowScreen({ stage = 0 }) {
  const state = (id) => {
    const k = ORDER.indexOf(id);
    if (k < 0) return stage >= 6 ? 'skip' : undefined;
    if (stage > k + 1) return 'done';
    if (stage === k + 1) return 'run';
    return undefined;
  };
  const ran = stage > 0;
  // Before the run, the logs show the previous scheduled run, which went the same way.
  const lines = ran
    ? ORDER.filter((id) => state(id)).flatMap((id, k) => {
      const [who, what] = LOG[id];
      if (id === 'start') return [{ id, t: stamp(k), who, what, ok: true }];
      const out = [{ id: `${id}-s`, t: stamp(k), who, what: 'Started execution' }];
      if (state(id) === 'done') out.push({ id, t: stamp(k), who, what, ok: true });
      return out;
    })
    : [];
  return (
    <div className="u-screen pw">
      <div className="pw-head">
        <span className="pw-logo"><Art name="logo" size={24} /></span>
        <b>escalateOverdueTickets</b>
        <span className="pw-saved"><Cloud size={15} /> All changes saved</span>
        <span className="pw-env"><Variable size={15} /> Env <b>Development</b></span>
        <s />
        <span className="pw-toggle">Enable <i /></span>
        <span className="pw-run" data-qs="run" data-busy={(ran && stage < 6) || undefined}><Play size={13} fill="currentColor" /> Run</span>
      </div>
      <div className="pw-rail"><Zap size={17} /></div>
      <div className="pw-canvas">
        <svg className="pw-edges" width="1236" height="400" aria-hidden="true">
          {EDGES.map((e) => {
            const on = state(e[0]) === 'done' && ['run', 'done'].includes(state(e[1]));
            return <path key={e.join()} d={edgePath(e)} data-on={on || undefined} />;
          })}
        </svg>
        {NODES.map(({ id, label, x, y, branch }) => (
          <div key={id} className="pw-node" data-state={state(id)} style={{ left: x, top: y, width: NODE_W, height: NODE_H }}>
            {id !== 'start' && <i className="pw-in" />}
            <NodeIcon id={id} />
            <span>{label}</span>
            {state(id) === 'run' && <em><LoaderCircle size={14} className="po-spin" /></em>}
            {state(id) === 'done' && <em data-ok><Check size={10} strokeWidth={3} /></em>}
            {branch ? <><i className="pw-out" data-b="true" /><i className="pw-out" data-b="false" /></> : !['slack', 'resp'].includes(id) && <i className="pw-out" />}
          </div>
        ))}
        <div className="pw-zoom"><ZoomIn size={15} /><ZoomOut size={15} /><Maximize size={14} /><LockOpen size={14} /></div>
      </div>
      <div className="pw-logs">
        <div className="pw-col">
          <b className="pw-col__head">Logs</b>
          {ran && (
            <span className="pw-runitem" data-on>
              {stage < 6 ? <LoaderCircle size={14} className="po-spin" /> : <i className="pw-okdot"><Check size={9} strokeWidth={3} /></i>}
              A few seconds ago
            </span>
          )}
          <span className="pw-runitem" data-on={!ran || undefined}><i className="pw-okdot"><Check size={9} strokeWidth={3} /></i> An hour ago</span>
        </div>
        <div className="pw-col">
          <b className="pw-col__head">Nodes</b>
          <span className="pw-noderow" data-on><Layers size={15} /> All Nodes</span>
          {NODES.map(({ id, label }) => (
            <span key={id} className="pw-noderow" data-skip={state(id) === 'skip' || undefined}>
              <NodeIcon id={id} size={11} />{id === 'start' ? 'Start trigger' : label}
            </span>
          ))}
        </div>
        <div className="pw-lines">
          <b className="pw-col__head"><span>Logs</span></b>
          {(ran ? lines : ORDER.flatMap((id, k) => {
            const [who, what] = LOG[id];
            const t = `[Thu Dec 24 2026 08:00:0${k} GMT+0000]`;
            return id === 'start' ? [{ id, t, who, what, ok: true }] : [{ id: `${id}-s`, t, who, what: 'Started execution' }, { id, t, who, what, ok: true }];
          })).map((l) => (
            <p key={l.id} data-ok={l.ok || undefined}>
              <span className="pw-tick">{l.ok && <i className="pw-okdot"><Check size={9} strokeWidth={3} /></i>}</span>
              <span className="pw-time">{l.t}</span> <b>{l.who}:</b> {l.what}
            </p>
          ))}
          {stage >= 6 && <p data-skip><span className="pw-tick" /><span className="pw-time">{stamp(5)}</span> <b>response1:</b> Skipped</p>}
        </div>
      </div>
      <div className="pw-foot"><span><PanelBottomClose size={15} /> Collapse</span><s /><span>Logs</span></div>
    </div>
  );
}

/* ---------- 4. Release: the version menu ---------- */

export const ReleaseScreen = (props) => <VisualEditor built={3} {...props} />;

/* ---------- 5. Control access: workspace settings, Groups ---------- */

const ROLES = [['admin', 'Admin', 2], ['builder', 'Builder', 5], ['enduser', 'End-user', 24]];
const PERMS = [
  ['Apps', [['apps-create', 'Create', 'Create apps in this workspace'], ['apps-delete', 'Delete', 'Delete any app in this workspace']]],
  ['Workflows', [['wf-create', 'Create', 'Create workflows in this workspace'], ['wf-delete', 'Delete', 'Delete any workflow in this workspace']]],
  ['Data sources', [['ds-create', 'Create', 'Create data source connections in this workspace'], ['ds-delete', 'Delete', 'Delete any data source in this workspace']]],
  ['Folder', [['folder', 'Create/Update/Delete', 'All operations on folders']]],
];
const SETTINGS = ['Users', 'Groups', 'Workspace login', 'Workspace constants', 'Custom styles', 'Themes', 'Configure Git'];
const NAV = ['home', 'apps', 'modules', 'database', 'sources', 'workspace'];

/** role: the selected default group. off: permissions unticked for builders. */
export function GroupsScreen({ role = 'admin', off = [] }) {
  const [, title, count] = ROLES.find(([id]) => id === role);
  const ticked = (key) => role === 'admin' || (role === 'builder' && !off.includes(key));
  return (
    <div className="u-screen pg">
      <div className="u-nav">
        <Art name="logo" size={26} />
        <div className="u-nav__top">{NAV.map((n) => <span key={n}><Art name={n} size={n === 'modules' ? 18 : 25} /></span>)}</div>
        <div className="u-nav__foot">{['bell', 'moon', 'gear'].map((n) => <span key={n} data-active={n === 'gear' || undefined}><Art name={n} size={n === 'moon' ? 19 : 25} /></span>)}</div>
      </div>
      <div className="pg-side">
        <b>Workspace settings</b>
        {SETTINGS.map((s) => <span key={s} data-on={s === 'Groups' || undefined}>{s}</span>)}
        <span className="pg-ws">Northwind <ChevronDown size={16} /></span>
      </div>
      <div className="pg-main">
        <div className="pg-crumbs">Workspace settings <ChevronRight size={14} /> <b>Groups</b></div>
        <div className="pg-top"><span>4 Groups</span><span className="pg-add"><Plus size={15} /> Add new group</span></div>
        <div className="pg-card">
          <div className="pg-groups">
            <small><UserCog size={14} /> USER ROLE</small>
            {ROLES.map(([id, name]) => <span key={id} data-qs={`role-${id}`} data-on={id === role || undefined}>{name}</span>)}
            <small><Users size={14} /> CUSTOM GROUPS <Search size={13} /><Plus size={14} /></small>
            <span>Support agents</span>
          </div>
          <div className="pg-detail">
            <div className="pg-detail__head"><b>{title} ({count})</b><span className="pg-pill"><Info size={14} /> Default group</span></div>
            <div className="pg-tabs"><span><Users size={14} /> Users</span><span data-on><Lock size={14} /> Permissions</span><span><FolderLock size={14} /> Granular access</span></div>
            <div className="pg-table">
              <div className="pg-table__head"><span>Resource</span><span>Permissions</span></div>
              {PERMS.map(([resource, items]) => (
                <div key={resource} className="pg-row">
                  <span>{resource}</span>
                  <div>
                    {items.map(([key, name, text]) => (
                      <span key={key} className="pg-perm">
                        <i className="pg-check" data-qs={`perm-${key}`} data-on={ticked(key) || undefined} data-locked={role !== 'builder' || undefined}>{ticked(key) && <Check size={11} strokeWidth={3} />}</i>
                        <span><b>{name}</b><small>{text}</small></span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
