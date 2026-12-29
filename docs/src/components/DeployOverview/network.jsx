import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Database, Globe, Network, Server } from 'lucide-react';
import Art from '../Quickstart/ui/art';

/* HTTP proxy and subpath pages: a flow of what goes through the proxy, and two builders
   that turn what you type into the environment variables to set. */

/* A code block with a copy button, for the lines a builder produces. */
function Output({ label, text, lang = 'env' }) {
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
        <button type="button" className="dp-cmd__copy" onClick={copy} aria-label={`Copy ${label}`}>
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="dp-out__code" data-lang={lang}>{text}</pre>
    </div>
  );
}

function Field({ label, hint, children }) {
  return (
    <label className="dp-field-row">
      <span className="dp-field-row__label">{label}{hint && <small>{hint}</small>}</span>
      {children}
    </label>
  );
}

/* ---------- HTTP proxy: what goes through it ---------- */

const ROUTES = [
  {
    id: 'proxy',
    label: 'HTTP and HTTPS requests',
    to: [<Globe size={18} />, 'API or service', 'On the internet'],
    facts: [
      ['Goes through the proxy', 'Outgoing HTTP and HTTPS requests, such as REST API queries'],
      ['Set', <code key="v">TOOLJET_HTTP_PROXY</code>],
      ['Check', <>The startup log says <code key="v">Setting up global HTTP proxy</code></>],
    ],
  },
  {
    id: 'skip',
    label: 'Hosts you exclude',
    direct: true,
    inside: true,
    to: [<Server size={18} />, 'Internal service', 'Such as PostgREST'],
    facts: [
      ['Goes directly', 'Hosts you list, such as PostgREST or your internal APIs'],
      ['Set', <code key="v">GLOBAL_AGENT_NO_PROXY</code>],
      ['For example', <code key="v">localhost,postgrest,*.internal.example.com</code>],
    ],
  },
  {
    id: 'db',
    label: 'Database connections',
    direct: true,
    to: [<Database size={18} />, 'Database', 'PostgreSQL, Redis and others'],
    facts: [
      ['Goes directly', 'Connections that aren’t HTTP: PostgreSQL, Redis and the databases you query'],
      ['Set', 'Nothing'],
      ['Why', 'The proxy only carries HTTP and HTTPS requests'],
    ],
  },
];

/** What ToolJet sends through the proxy, and what goes straight to its destination. */
export function ProxyFlow() {
  const [tab, setTab] = useState(0);
  const route = ROUTES[tab];
  const [icon, title, sub] = route.to;
  return (
    <div className="po-map dp-ai dp-px">
      <div className="dp-ai__tabs" role="tablist" aria-label="Kinds of connection">
        {ROUTES.map((r, i) => (
          <button key={r.id} type="button" role="tab" aria-selected={tab === i} onClick={() => setTab(i)}>{r.label}</button>
        ))}
      </div>
      <div className="dp-ai__flow dp-px__flow" data-direct={route.direct || undefined} data-inside={route.inside || undefined} role="tabpanel" aria-label={route.label}>
        <span className="dp-ai__net"><b>Your network</b></span>
        <span className="dp-ai__box"><i><Art name="logo" size={20} /></i><b>ToolJet</b><small>Your server</small></span>
        <span className="dp-ai__wire" aria-hidden="true" />
        <span className="dp-ai__box dp-px__proxy"><i><Network size={18} /></i><b>Your proxy</b><small>{route.direct ? 'Skipped' : 'TOOLJET_HTTP_PROXY'}</small></span>
        <span className="dp-ai__wire" aria-hidden="true" />
        <span className="dp-ai__box dp-px__to" key={route.id}><i>{icon}</i><b>{title}</b><small>{sub}</small></span>
        <span className="dp-px__bypass" aria-hidden="true"><i /><i /><i /></span>
      </div>
      <dl className="dp-ai__facts">
        {route.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
    </div>
  );
}

/* ---------- HTTP proxy: build the variable ---------- */

/** Type the proxy's address, and optionally a sign-in and hosts to skip, and get the lines to set. */
export function ProxyBuilder() {
  const [host, setHost] = useState('proxy.example.com');
  const [port, setPort] = useState('8080');
  const [user, setUser] = useState('');
  const [pass, setPass] = useState('');
  const [skip, setSkip] = useState('');

  const cleanHost = host.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const badPort = port.trim() !== '' && !/^\d{1,5}$/.test(port.trim());
  const auth = user.trim() ? `${encodeURIComponent(user.trim())}${pass ? `:${encodeURIComponent(pass)}` : ''}@` : '';
  const url = `http://${auth}${cleanHost || 'proxy.example.com'}${port.trim() && !badPort ? `:${port.trim()}` : ''}`;
  const hosts = skip.split(/[\s,]+/).filter(Boolean).join(',');
  const lines = [`TOOLJET_HTTP_PROXY=${url}`, ...(hosts ? [`GLOBAL_AGENT_NO_PROXY=${hosts}`] : [])].join('\n');

  return (
    <div className="dp-build">
      <div className="dp-build__form">
        <Field label="Proxy host"><input value={host} onChange={(e) => setHost(e.target.value)} placeholder="proxy.example.com" spellCheck={false} /></Field>
        <Field label="Port" hint={badPort ? 'Numbers only' : undefined}><input value={port} onChange={(e) => setPort(e.target.value)} placeholder="8080" inputMode="numeric" data-bad={badPort || undefined} /></Field>
        <Field label="Username" hint="Optional"><input value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" spellCheck={false} /></Field>
        <Field label="Password" hint="Optional"><input value={pass} onChange={(e) => setPass(e.target.value)} type="password" autoComplete="new-password" /></Field>
        <Field label="Reach these hosts directly" hint="Optional, comma-separated"><input value={skip} onChange={(e) => setSkip(e.target.value)} placeholder="localhost,postgrest" spellCheck={false} /></Field>
      </div>
      <Output label="Environment variables" text={lines} />
    </div>
  );
}

/* ---------- Subpath: split the address ---------- */

/** Type the address your users will open, and see how it splits into TOOLJET_HOST and SUB_PATH. */
export function SubpathBuilder() {
  const [text, setText] = useState('https://www.yourcompany.com/apps/tooljet');
  let parsed = null;
  try {
    const u = new URL(text.trim());
    if (u.protocol === 'http:' || u.protocol === 'https:') parsed = u;
  } catch (e) { /* not a full address yet */ }

  const origin = parsed?.origin;
  const path = parsed ? `/${parsed.pathname.split('/').filter(Boolean).join('/')}/`.replace(/^\/\/$/, '/') : null;
  const root = path === '/';
  const env = parsed ? [`TOOLJET_HOST=${origin}`, ...(root ? [] : [`SUB_PATH=${path}`])].join('\n') : '';
  const nginx = parsed && !root ? [
    `location ${path} {`,
    '    proxy_pass http://tooljet:80;',
    '    proxy_http_version 1.1;',
    '    proxy_set_header Host $host;',
    '    proxy_set_header Upgrade $http_upgrade;',
    '    proxy_set_header Connection "upgrade";',
    '}',
  ].join('\n') : '';

  return (
    <div className="dp-build dp-sub">
      <Field label="Where your users will open ToolJet">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="https://www.yourcompany.com/apps/tooljet" spellCheck={false} data-bad={(!parsed && text.trim() !== '') || undefined} />
      </Field>
      {parsed ? (
        <>
          <div className="dp-sub__url" aria-label="How the address splits">
            <span className="dp-sub__part" data-part="host"><code>{origin}</code><small>TOOLJET_HOST</small></span>
            {!root && <span className="dp-sub__part" data-part="path"><code>{path}</code><small>SUB_PATH</small></span>}
          </div>
          {root && <p className="dp-sub__note">This address has no path, so ToolJet runs at the root of its domain and you don’t need <code>SUB_PATH</code>.</p>}
          <Output label="Environment variables" text={env} />
          {!root && <Output label="nginx, for example" text={nginx} lang="nginx" />}
        </>
      ) : (
        <p className="dp-sub__note" data-bad>Enter the full address, starting with <code>https://</code>.</p>
      )}
    </div>
  );
}
