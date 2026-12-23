import React from 'react';
import { m } from 'motion/react';
import {
  Bot, Check, CircleMinus, Clock, CodeXml, Database, GitBranch, Globe, LayoutDashboard, LoaderCircle,
  MessageSquare, MousePointerClick, Play, Plus, Sheet, Split, Table, Webhook,
} from 'lucide-react';
import usePlay from './usePlay';
import Caption from './Caption';

/* One fictional support desk runs through every scene. */
const TICKETS = [
  ['Harbor Foods', 'Invoice shows last month’s total', 'Open'],
  ['Brightline Travel', 'Booking export is missing two columns', 'In progress'],
  ['Kestrel Freight', 'Tracking page loads slowly', 'In progress'],
  ['Orchard Labs', 'Add single sign-on for the team', 'Open'],
];

const Win = ({ title, end, dark, children }) => (
  <div className="po-win" data-dark={dark || undefined}>
    <div className="po-win__bar"><i /><i /><i /><span>{title}</span>{end}</div>
    <div className="po-win__body">{children}</div>
  </div>
);

const Status = ({ s }) => <em className="po-status" data-s={s}>{s}</em>;

/** The finished support desk, small. */
function MiniApp({ dropped, animate }) {
  return (
    <div className="po-mini">
      <div className="po-mini__head">
        <b>Support Desk</b>
        {dropped && <span className={`po-mini__btn${animate ? ' po-drop' : ''}`}><Plus size={12} aria-hidden="true" /> New ticket</span>}
      </div>
      <div className="po-mini__stats">
        {[['Open', '24'], ['In progress', '9'], ['Resolved today', '31']].map(([k, v]) => <span key={k}><small>{k}</small><b>{v}</b></span>)}
      </div>
      <div className="po-mini__table">
        {TICKETS.map(([who, issue, s]) => <span key={who}><b>{who}</b><small>{issue}</small><Status s={s} /></span>)}
      </div>
    </div>
  );
}

/** Tabs that are also the scene's steps: playback runs through them, and readers can pick one. */
const Tabs = ({ items, step, go, label }) => (
  <div className="po-tabs" role="group" aria-label={label}>
    {items.map((item, i) => (
      <button type="button" key={item} aria-pressed={i === step} onClick={() => go(i)}>{item}</button>
    ))}
  </div>
);

/* ---------- 1. Build ---------- */

const PARTS = [['Table', Table], ['Button', MousePointerClick], ['Chart', LayoutDashboard], ['Form', Sheet], ['Text input', CodeXml], ['Dropdown', Split]];
const CODE = [
  [['k', 'import'], ['p', ' { '], ['v', 'useAppQuery'], ['p', ' } '], ['k', 'from'], ['s', " '../tooljet.gen'"], ['p', ';']],
  [['k', 'import'], ['p', ' { '], ['v', 'TicketTable'], ['p', ' } '], ['k', 'from'], ['s', " './TicketTable'"], ['p', ';']],
  [],
  [['k', 'export function '], ['f', 'Tickets'], ['p', '() {']],
  [['p', '  '], ['k', 'const '], ['v', 'tickets'], ['p', ' = '], ['f', 'useAppQuery'], ['p', '('], ['s', "'getTickets'"], ['p', ');']],
  [['p', '  '], ['k', 'return '], ['p', '<'], ['t', 'TicketTable'], ['v', ' rows'], ['p', '={tickets.data} />;']],
  [['p', '}']],
];
const BUILD_SAY = [
  'Visual Builder: drag components onto the canvas and connect them to queries.',
  'React Builder: the same application, written in React and TypeScript.',
];
const BUILD_HOLDS = [3800];

export function BuildScene() {
  const { ref, step, ended, replay, go } = usePlay(1, BUILD_HOLDS);
  return (
    <figure ref={ref} className="po-scene" aria-label="One application in Visual Builder and in React Builder">
      <Tabs items={['Visual Builder', 'React Builder']} step={step} go={go} label="Builder" />
      <Win title={step ? 'Support Desk · React Builder' : 'Support Desk · Visual Builder'}>
        {step === 0 ? (
          <div className="po-build po-fade" key="visual">
            <div className="po-build__parts">
              <b>Components</b>
              {PARTS.map(([name, Icon]) => <span key={name} data-on={name === 'Button' || undefined}><i><Icon size={15} aria-hidden="true" /></i>{name}</span>)}
            </div>
            <div className="po-build__canvas"><MiniApp dropped animate /></div>
          </div>
        ) : (
          <div className="po-build po-build--code po-fade" key="react">
            <pre className="po-code" aria-label="Tickets.tsx">
              {CODE.map((line, i) => (
                // eslint-disable-next-line react/no-array-index-key
                <span key={i} style={{ animationDelay: `${i * 90}ms` }}><i>{i + 1}</i>{line.map(([k, t], j) => <span key={j} className={`c-${k}`}>{t}</span>)}{'\n'}</span>
              ))}
            </pre>
            <div className="po-build__canvas"><MiniApp dropped /></div>
          </div>
        )}
      </Win>
      <Caption text={BUILD_SAY[step]} lines={BUILD_SAY} label="Build" ended={ended} onReplay={replay} />
    </figure>
  );
}

/* ---------- 2. Connect data ---------- */

const SOURCES = [
  { name: 'PostgreSQL', icon: Database, query: ['SELECT customer, issue, status', 'FROM tickets', "WHERE status <> 'Resolved'"], code: true, say: 'A SQL query reads open tickets from PostgreSQL.' },
  { name: 'REST API', icon: Globe, query: ['GET  https://api.example.com/v1/tickets', 'Params  status = open, in_progress'], code: true, say: 'The same tickets from a REST API: the query sets the method, URL and parameters.' },
  { name: 'Google Sheets', icon: Sheet, query: ['Operation  Read data', 'Sheet  Tickets', 'Range  A1:C200'], say: 'From Google Sheets: the query reads a range of a sheet.' },
  { name: 'ToolJet Database', icon: Table, query: ['Table  tickets', 'Filter  status  is not  Resolved'], say: 'From ToolJet Database: the query picks a table and filters it, without any SQL.' },
];
const DATA_HOLDS = [3000, 3000, 3000];

export function DataScene() {
  const { ref, step, ended, replay, go } = usePlay(SOURCES.length - 1, DATA_HOLDS);
  const source = SOURCES[step];
  return (
    <figure ref={ref} className="po-scene" aria-label="One query against different data sources">
      <Win title="Support Desk · Queries">
        <div className="po-data">
          <div className="po-data__sources" role="group" aria-label="Data source">
            <b>Data sources</b>
            {SOURCES.map(({ name, icon: Icon }, i) => (
              <button type="button" key={name} aria-pressed={i === step} onClick={() => go(i)}>
                <i><Icon size={15} aria-hidden="true" /></i>{name}
              </button>
            ))}
          </div>
          <div className="po-data__query">
            <div className="po-data__head">
              <b>getTickets</b>
              <span className="po-pill"><source.icon size={13} aria-hidden="true" /> {source.name}</span>
              <span className="po-run"><Play size={12} aria-hidden="true" /> Run</span>
            </div>
            <div key={`q${step}`} className={`po-data__text po-fade${source.code ? ' po-data__text--code' : ''}`}>
              {source.query.map((line) => <span key={line}>{line}</span>)}
            </div>
            <div key={`r${step}`} className="po-data__rows">
              {TICKETS.map(([who, issue, s], i) => (
                <span key={who} style={{ animationDelay: `${300 + i * 110}ms` }}><b>{who}</b><small>{issue}</small><Status s={s} /></span>
              ))}
            </div>
          </div>
        </div>
      </Win>
      <Caption text={source.say} lines={SOURCES.map((s) => s.say)} label="Connect data" ended={ended} onReplay={replay} />
    </figure>
  );
}

/* ---------- 3. Automate ---------- */

const FLOW = [
  [Clock, 'Schedule', 'Every hour'],
  [Database, 'Query', 'getOverdueTickets'],
  [Split, 'If', 'Priority is High'],
  [Bot, 'AI agent', 'Draft a reply'],
  [MessageSquare, 'Slack', 'Notify the team'],
];
const FLOW_SAY = [
  'A workflow starts from an application, a webhook or a schedule. This one runs every hour.',
  'The schedule starts a run.',
  'A query finds tickets that are overdue.',
  'An If node keeps the high-priority tickets.',
  'An AI agent drafts a reply to each one.',
  'A Slack node tells the team.',
  'The run is complete.',
];
const FLOW_HOLDS = [2200, 1100, 1300, 1300, 1600, 1200];

export function AutomateScene() {
  const { ref, step, ended, replay } = usePlay(FLOW.length + 1, FLOW_HOLDS);
  const state = (i) => {
    if (step > i + 1) return 'done';
    if (step === i + 1) return 'run';
    return undefined;
  };
  return (
    <figure ref={ref} className="po-scene" aria-label="A workflow run, node by node">
      <Win title="Escalate overdue tickets · Workflow">
        <div className="po-flow">
          <div className="po-flow__triggers">
            <small>Starts from</small>
            <span><MousePointerClick size={12} aria-hidden="true" /> Application</span>
            <span><Webhook size={12} aria-hidden="true" /> Webhook</span>
            <span data-on><Clock size={12} aria-hidden="true" /> Schedule</span>
          </div>
          <ol className="po-flow__nodes">
            {FLOW.map(([Icon, kind, what], i) => (
              <li key={kind} data-state={state(i)}>
                <i><Icon size={16} aria-hidden="true" /></i>
                <span><small>{kind}</small><b>{what}</b></span>
                <em aria-hidden="true">
                  {state(i) === 'done' && <Check size={13} />}
                  {state(i) === 'run' && <LoaderCircle size={13} className="po-spin" />}
                </em>
              </li>
            ))}
          </ol>
          <div className="po-flow__log" data-done={ended || undefined}>
            {ended ? <><Check size={13} aria-hidden="true" /> Run completed · 5 of 5 nodes</> : step > 0 ? <><LoaderCircle size={13} className="po-spin" aria-hidden="true" /> Running</> : 'Next run in 12 minutes'}
          </div>
        </div>
      </Win>
      <Caption text={FLOW_SAY[step]} lines={FLOW_SAY} label="Automate" ended={ended} onReplay={replay} />
    </figure>
  );
}

/* ---------- 4. Release ---------- */

const ENVS = ['Development', 'Staging', 'Production'];
const RELEASE_SAY = [
  'Version v4 is saved in development. Users still see v3.',
  'v4 is promoted to staging for testing.',
  'v4 is promoted to production.',
  'v4 is released to users. v3 stays available to roll back to.',
];
const RELEASE_HOLDS = [2600, 2200, 2200];

export function ReleaseScene() {
  const { ref, step, ended, replay } = usePlay(3, RELEASE_HOLDS);
  const v4 = Math.min(step, 2);
  const released = step === 3;
  return (
    <figure ref={ref} className="po-scene" aria-label="A version promoted from development to production and released">
      <Win title="Support Desk · Versions">
        <div className="po-release">
          {ENVS.map((env, i) => (
            <div key={env} className="po-lane" data-env={i}>
              <b><i />{env}</b>
              {i === v4 && (
                <m.span layoutId="po-v4" className="po-ver" data-on transition={{ type: 'spring', stiffness: 260, damping: 28 }}>
                  v4 <small>{released ? 'Released' : 'Saved'}</small>
                </m.span>
              )}
              {i === 2 && (
                <span className="po-ver" data-old={released || undefined}>
                  v3 <small>{released ? 'Previous release' : 'Released'}</small>
                </span>
              )}
              {i === 0 && released && <span className="po-ver po-ver--draft po-fade">v5 <small>Draft</small></span>}
            </div>
          ))}
        </div>
        <div className="po-release__git"><GitBranch size={13} aria-hidden="true" /> GitSync · connected to a GitHub repository</div>
      </Win>
      <Caption text={RELEASE_SAY[step]} lines={RELEASE_SAY} label="Release" ended={ended} onReplay={replay} />
    </figure>
  );
}

/* ---------- 5. Control access ---------- */

const ROLES = ['Admin', 'Builder', 'End user'];
// From the default permissions of each role. y: allowed, c: configurable per group, n: not allowed.
const PERMISSIONS = [
  ['Create, edit and release apps', 'y', 'c', 'n'],
  ['Use released apps', 'y', 'c', 'c'],
  ['Data sources', 'y', 'c', 'n'],
  ['Workflows', 'y', 'c', 'n'],
  ['Workspace constants', 'y', 'c', 'n'],
];
const ACCESS = { y: ['Allowed', Check], c: ['Configurable', Split], n: ['No access', CircleMinus] };
const AUDIT = [
  ['Maya Chen', 'released Support Desk v4', '2 min ago'],
  ['Ana Ruiz', 'signed in with SAML', '9 min ago'],
  ['Theo Park', 'updated the getTickets query', '24 min ago'],
  ['Maya Chen', 'added Sam Ortiz to Support agents', '1 h ago'],
];
const ACCESS_SAY = [
  'Admins have full access to the workspace.',
  'Builders build applications. What they can do is set per group.',
  'End users use the released applications they are given access to.',
];
const ACCESS_HOLDS = [2600, 2600];

export function AccessScene() {
  const { ref, step, ended, replay, go } = usePlay(2, ACCESS_HOLDS);
  return (
    <figure ref={ref} className="po-scene" aria-label="Default permissions of each role, and the audit log">
      <Tabs items={ROLES} step={step} go={go} label="Role" />
      <Win title="Workspace settings">
        <div className="po-access">
          <div className="po-access__perms" key={step}>
            <b>Default permissions · {ROLES[step]}</b>
            {PERMISSIONS.map(([what, ...by], i) => {
              const [label, Icon] = ACCESS[by[step]];
              return (
                <span key={what} className="po-fade" style={{ animationDelay: `${i * 60}ms` }}>
                  {what}
                  <em data-a={by[step]}><Icon size={12} aria-hidden="true" /> {label}</em>
                </span>
              );
            })}
            <div className="po-access__sso"><small>Sign in with</small> SAML · OpenID Connect · LDAP · Google · GitHub</div>
          </div>
          <div className="po-access__audit">
            <b>Audit log</b>
            {AUDIT.map(([who, did, when]) => <span key={did}><strong>{who}</strong> {did}<small>{when}</small></span>)}
          </div>
        </div>
      </Win>
      <Caption text={ACCESS_SAY[step]} lines={ACCESS_SAY} label="Control access" ended={ended} onReplay={replay} />
    </figure>
  );
}
