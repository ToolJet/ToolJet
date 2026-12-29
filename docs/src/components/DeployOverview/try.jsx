import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Database, Layers, Table2 } from 'lucide-react';
import Art from '../Quickstart/ui/art';

/* Try ToolJet: the docker run command, with a port you choose, explained flag by flag. */

const PORTS = [80, 8080, 8000];
/* Ports the Try container already uses inside itself. */
const TAKEN = { 3000: 'PostgREST', 5432: 'PostgreSQL', 6379: 'Redis' };

const address = (port) => (port === 80 ? 'http://localhost' : `http://localhost:${port}`);

/* The command as lines of [id, text]. A port other than 80 needs PORT and TOOLJET_HOST to match. */
const linesFor = (port) => [
  ['run', 'docker run'],
  ['name', '--name tooljet'],
  ['restart', '--restart unless-stopped'],
  ['ports', `-p ${port}:${port}`],
  ...(port === 80 ? [] : [['port', `-e PORT=${port}`], ['host', `-e TOOLJET_HOST=${address(port)}`]]),
  ['platform', '--platform linux/amd64'],
  ['volume', '-v tooljet_data:/var/lib/postgresql/16/main'],
  ['image', 'tooljet/try:ee-lts-latest'],
];

const sayFor = (id, port) => ({
  run: 'Starts a new container.',
  name: 'Names the container tooljet, so you can stop and start it by name.',
  restart: 'Starts ToolJet again whenever Docker restarts, unless you stopped it yourself.',
  ports: port === 80 ? 'Makes ToolJet reachable on port 80 of your computer, at http://localhost.' : `Makes ToolJet reachable on port ${port} of your computer.`,
  port: `Tells ToolJet to listen on port ${port} inside the container.`,
  host: 'The address you open ToolJet at. It includes the port whenever the port isn’t 80.',
  platform: 'Uses the x86-64 image. On computers with Arm processors, Docker runs it under emulation.',
  volume: 'Keeps the database in a Docker volume named tooljet_data, so your applications and users are still there when you re-create the container.',
  image: 'The Try image: ToolJet with PostgreSQL 16, PostgREST and Redis inside.',
})[id];

const HINT = 'Point at any part of the command to see what it does.';

/**
 * The command to try ToolJet. Choose a port and the command changes to match; point at a
 * flag to read what it does; copy it in one click.
 */
export function TryCommand() {
  const [port, setPort] = useState(80);
  const [other, setOther] = useState('');
  const [hover, setHover] = useState(null);
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const typed = Number(other);
  const otherOn = other !== '' && !PORTS.includes(port);
  const problem = other === '' ? null
    : !Number.isInteger(typed) || typed < 1 || typed > 65535 ? 'Enter a port from 1 to 65535.'
    : TAKEN[typed] ? `The container already uses port ${typed} for ${TAKEN[typed]}. Choose another port.`
    : null;

  const lines = linesFor(port);
  const text = lines.map(([, t], i) => (i === 0 ? t : `  ${t}`) + (i < lines.length - 1 ? ' \\' : '')).join('\n');
  const point = (id) => ({ onPointerEnter: () => setHover(id), onPointerLeave: () => setHover(null), onFocus: () => setHover(id), onBlur: () => setHover(null) });
  const say = hover ? sayFor(hover, port) : HINT;
  // Every caption the command can show, laid out in one cell so the caption keeps its height.
  const shown = port === 80 ? 8080 : port;
  const all = [...new Set([HINT, ...linesFor(shown).map(([id]) => sayFor(id, shown)), ...linesFor(80).map(([id]) => sayFor(id, 80))])];

  const choose = (value) => { setPort(value); setOther(''); };
  const type = (value) => {
    setOther(value);
    const n = Number(value);
    if (value !== '' && Number.isInteger(n) && n >= 1 && n <= 65535 && !TAKEN[n]) setPort(n);
  };
  const copy = () => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <div className="dp-try">
      <div className="dp-cmd">
        <div className="dp-cmd__bar">
          <span className="dp-cmd__label" id="dp-port-label">Port</span>
          <span className="dp-choice__options" role="radiogroup" aria-labelledby="dp-port-label">
            {PORTS.map((p) => (
              <button key={p} type="button" role="radio" aria-checked={port === p && !otherOn} onClick={() => choose(p)}>{p}</button>
            ))}
            <label className="dp-cmd__other" data-on={otherOn || undefined} data-bad={problem ? '' : undefined}>
              <span>Other</span>
              <input type="text" inputMode="numeric" value={other} placeholder="3001" aria-label="Another port" onChange={(e) => type(e.target.value.trim())} />
            </label>
          </span>
          <button type="button" className="dp-cmd__copy" onClick={copy} aria-label="Copy the command">
            {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
        <pre className="dp-cmd__code" aria-label={text}>
          {lines.map(([id, t], i) => (
            <span key={id} className="dp-cmd__line">
              {i > 0 && '  '}
              <span className="dp-cmd__flag" data-on={hover === id || undefined} data-new={id === 'port' || id === 'host' || undefined} tabIndex={0} {...point(id)}>{t}</span>
              {i < lines.length - 1 && <span className="dp-cmd__cont"> \</span>}
            </span>
          ))}
        </pre>
        <p className="dp-cmd__say" role="status">
          {problem
            ? <span data-on data-bad>{problem}</span>
            : all.map((line) => <span key={line} aria-hidden={line !== say} data-on={line === say || undefined}>{line}</span>)}
        </p>
      </div>
      <p className="dp-try__open">
        When the logs say ToolJet has started, open <code>{address(port)}</code> in your browser and set up your admin account.
      </p>
    </div>
  );
}

const PARTS = [
  [<Art name="logo" size={20} />, 'ToolJet', 'The ToolJet server, serving the app and the API.'],
  [<Database size={18} />, 'PostgreSQL 16', 'Holds your applications, users and data, in the tooljet_data volume.'],
  [<Table2 size={18} />, 'PostgREST', 'Provides the API for ToolJet Database, the tables you create in ToolJet.'],
  [<Layers size={18} />, 'Redis', 'The Redis ToolJet uses, running in the same container.'],
];

/** What runs inside the Try container. */
export function TryParts() {
  return (
    <div className="dp-hosts dp-try-parts">
      {PARTS.map(([icon, title, text]) => (
        <div key={title} className="dp-host">
          <span className="dp-need__head"><i>{icon}</i><b>{title}</b></span>
          <p>{text}</p>
        </div>
      ))}
    </div>
  );
}
