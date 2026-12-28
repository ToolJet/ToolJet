import React from 'react';
import { ChevronDown, ChevronRight, CornerDownLeft, Eye, File, Files, Folder, GitBranch, KeyRound, Puzzle, Search, Settings, Workflow, X, Zap } from 'lucide-react';
import Art from '../Quickstart/ui/art';
import { Typed } from '../Quickstart/ui/kit';

/*
 * The screens the deployment scenes play, drawn at 1280×760 like the Quickstart's.
 * The log lines and the sign-up page are taken from ToolJet's own code.
 */

const RUN = `docker run --name tooljet \\
  --restart unless-stopped \\
  -p 80:80 --platform linux/amd64 \\
  -v tooljet_data:/var/lib/postgresql/16/main \\
  tooljet/try:ee-lts-latest`;

const BOOT = [
  '🚀 Starting ToolJet application bootstrap...',
  'Creating NestJS application...',
  '✅ NestJS application created successfully',
  '✅ Edition validation completed',
  '✅ Licensing initialization completed',
  'Starting server on :::80...',
];
const RULE = '='.repeat(60);
const READY = [RULE, '🚀 TOOLJET APPLICATION STARTED SUCCESSFULLY', RULE, 'Host: http://localhost', 'Port: 80'];

/* The right half of ToolJet's sign-up pages. */
const FEATURES = [
  [Zap, '#f5b638', 'Build apps, fast', 'Turn ideas into production-ready business applications in minutes with AI and low-code.'],
  [Workflow, '#4368e3', 'Automate business processes', 'Use workflows and AI agents to streamline processes and drive real outcomes.'],
  [Puzzle, '#8e4ec6', 'Connect your data', 'Integrate with 70+ data sources instantly.'],
  [KeyRound, '#30a46c', 'Secure by default', 'Enterprise-grade compliance: authentication, authorization, CI/CD, audit logs, and more.'],
];

function Field({ label, value, typed, password }) {
  return (
    <label className="dp-field">
      <span>{label} <i>*</i></span>
      <span className="dp-field__box" data-filled={value ? '' : undefined}>
        {value ? (password ? '••••••••••' : typed ? <Typed text={value} speed={28} /> : value) : <em>{password ? 'Create a password' : `Enter your ${label === 'Name' ? 'name' : 'work email'}`}</em>}
        {password && <Eye size={18} />}
      </span>
    </label>
  );
}

/* ToolJet's first screen on a new instance: create the admin account. */
function SetupPage({ filled, pressed }) {
  return (
    <div className="dp-setup">
      <div className="dp-setup__form">
        <span className="dp-setup__logo"><Art name="logo" size={26} /> ToolJet</span>
        <h6>Set up your admin account</h6>
        <Field label="Name" value={filled && 'Maya Patel'} typed />
        <Field label="Email" value={filled && 'maya.patel@northwind.example'} typed />
        <Field label="Password" value={filled} password />
        <span className="dp-setup__submit" data-qs="signup" data-on={filled || undefined} data-press={pressed || undefined}>Sign up <CornerDownLeft size={16} /></span>
        <p>By signing up you are agreeing to the<br /><u>Terms of Service</u> & <u>Privacy Policy</u></p>
      </div>
      <div className="dp-setup__art">
        <i className="dp-setup__glow" />
        <i className="dp-setup__glow dp-setup__glow--b" />
        <ul>
          {FEATURES.map(([Icon, color, title, text]) => (
            <li key={title}><span><Icon size={22} color={color} /></span><b>{title}</b><small>{text}</small></li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * Try ToolJet: a terminal runs the image, then a browser opens it.
 * typed: the command is in. logs: 1 boot lines, 2 ready. browser: the browser is open.
 * filled: the admin account form is filled in. pressed: Sign up is selected.
 */
export function TryScreen({ typed, logs = 0, browser, filled, pressed }) {
  return (
    <div className="u-screen dp-desk">
      <div className="dp-term" data-back={browser || undefined}>
        <div className="dp-term__bar"><i /><i /><i /><span>maya — docker — 120×36</span></div>
        <pre className="dp-term__body">
          <span className="dp-term__line"><b>~</b> <s>$</s> {typed ? <Typed text={RUN} speed={12} /> : <span className="u-caret" />}</span>
          {logs > 0 && BOOT.map((line, i) => <span key={line} className="dp-term__log" style={{ animationDelay: `${i * 180}ms` }}>{line}</span>)}
          {logs > 1 && READY.map((line, i) => <span key={`${i}-${line}`} className="dp-term__log dp-term__log--ok" style={{ animationDelay: `${i * 120}ms` }}>{line}</span>)}
        </pre>
      </div>
      {browser && (
        <div className="dp-browser">
          <div className="dp-browser__bar">
            <i /><i /><i />
            <span className="dp-browser__tab"><Art name="logo" size={14} /> ToolJet <X size={13} /></span>
          </div>
          <div className="dp-browser__url"><span>localhost/setup</span></div>
          <SetupPage filled={filled} pressed={pressed} />
        </div>
      )}
    </div>
  );
}

/* ---------- the .env file ---------- */

// [text, group]. Groups are lit one at a time.
const ENV = [
  ['# Where your users open ToolJet', 'host'],
  ['TOOLJET_HOST=https://tooljet.northwind.example', 'host'],
  ['', ''],
  ['# Keys that encrypt credentials and sessions', 'keys'],
  ['LOCKBOX_MASTER_KEY=3f9c1a7e52b04d8e9a61c2f7b8d03e54…', 'keys'],
  ['SECRET_KEY_BASE=b84e02d9c71f4a35e8b26d90f1a7c3e5…', 'keys'],
  ['', ''],
  ['# Application database', 'pg'],
  ['PG_HOST=postgres', 'pg'],
  ['PG_PORT=5432', 'pg'],
  ['PG_USER=tooljet', 'pg'],
  ['PG_PASS=••••••••••••', 'pg'],
  ['PG_DB=tooljet_production', 'pg'],
  ['', ''],
  ['# ToolJet Database and PostgREST', 'tjdb'],
  ['TOOLJET_DB=tooljet_db', 'tjdb'],
  ['TOOLJET_DB_HOST=postgres', 'tjdb'],
  ['TOOLJET_DB_USER=tooljet', 'tjdb'],
  ['TOOLJET_DB_PASS=••••••••••••', 'tjdb'],
  ['PGRST_JWT_SECRET=••••••••••••', 'tjdb'],
  ['PGRST_DB_URI=postgres://tooljet:••••@postgres:5432/tooljet_db', 'tjdb'],
  ['', ''],
  ['# Only for more than one instance', 'redis'],
  ['REDIS_HOST=redis', 'redis'],
  ['REDIS_PORT=6379', 'redis'],
];

function EnvLine({ text }) {
  if (text.startsWith('#')) return <code><span className="k-c">{text}</span></code>;
  const at = text.indexOf('=');
  if (at < 0) return <code>{text}</code>;
  return <code><span className="k-v">{text.slice(0, at)}</span><span className="k-p">=</span><span className="k-s">{text.slice(at + 1)}</span></code>;
}

const FILES = [['postgres_data', true], ['.env'], ['docker-compose.yaml'], ['internal.sh']];

/**
 * The .env file of a Docker Compose deployment, in an editor.
 * focus: the group of variables that is lit. keys: the terminal under the file shows openssl.
 */
export function EnvScreen({ focus, keys }) {
  return (
    <div className="u-screen dp-code">
      <div className="dp-code__bar"><i /><i /><i /><span>.env — tooljet</span></div>
      <div className="dp-code__rail"><Files size={24} data-on="" /><Search size={24} /><GitBranch size={24} /><Settings size={24} /></div>
      <div className="dp-code__side">
        <small>EXPLORER</small>
        <b><ChevronDown size={16} /> TOOLJET</b>
        {FILES.map(([name, folder]) => (
          <span key={name} data-on={name === '.env' || undefined}>
            {folder ? <><ChevronRight size={15} /><Folder size={16} /></> : <File size={16} />} {name}
          </span>
        ))}
      </div>
      <div className="dp-code__tab"><span><File size={15} /> .env <X size={14} /></span></div>
      <div className="dp-code__lines" data-focus={focus || undefined}>
        {ENV.map(([text, group], i) => (
          <div key={`${i}-${text}`} data-on={(focus && group === focus) || undefined}>
            <span>{i + 1}</span>
            <EnvLine text={text} />
          </div>
        ))}
      </div>
      {keys && (
        <div className="dp-code__term">
          <small><b>TERMINAL</b> PROBLEMS OUTPUT</small>
          <pre><s>$</s> openssl rand -hex 32{'\n'}<span className="dp-term__log">3f9c1a7e52b04d8e9a61c2f7b8d03e54c0a9f2e1d7b6845a3c2e1f0d9b8a7c6e</span></pre>
        </div>
      )}
      <div className="dp-code__foot"><GitBranch size={14} /> main <span>Ln 2, Col 49</span><span>Properties</span></div>
    </div>
  );
}
