import React, { useState } from 'react';
import { CircleAlert, CircleCheck, CircleX, Database, Layers, Monitor, ShipWheel, Workflow } from 'lucide-react';
import Art from '../Quickstart/ui/art';

/* System Requirements: what a deployment needs, worked out from how it runs. */

const SERVER = [['CPU', '1 vCPU'], ['Memory', '4 GB'], ['Storage', '8 GiB or more']];
const POSTGRES = [['CPU', '2 vCPUs'], ['Memory', '8 GB'], ['Storage', '20 GB, growing with your data']];
const REDIS = [['CPU', '1 vCPU'], ['Memory', '512 MB, or 1 GB in production'], ['Storage', '1 GB']];

/* A question with two answers, drawn as a segmented control. */
function Choice({ label, value, options, onChange }) {
  return (
    <div className="dp-choice" role="radiogroup" aria-label={label}>
      <span className="dp-choice__label">{label}</span>
      <span className="dp-choice__options">
        {options.map(([v, text]) => (
          <button key={text} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}>{text}</button>
        ))}
      </span>
    </div>
  );
}

/* One part of the deployment. stack draws it as a pile, for parts that run more than once. */
function Part({ icon, title, count, tag, state, specs, children, stack }) {
  return (
    <div className="dp-part-card" data-state={state} data-stack={stack || undefined}>
      <span className="dp-need__head"><i>{icon}</i><b>{title}</b></span>
      <span className="dp-part-card__tags">
        <small className="dp-part-card__tag">{tag}</small>
        {count && <small className="dp-part-card__count">{count}</small>}
      </span>
      {specs && (
        <dl>
          {specs.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}
        </dl>
      )}
      <p>{children}</p>
    </div>
  );
}

/**
 * Pick how many ToolJet instances you run and where workflow jobs run, and see the parts
 * you need with the smallest machine for each. Redis turns from built in to required as
 * soon as more than one container has to share the job queue.
 */
export function Sizer() {
  const [many, setMany] = useState(false);
  const [workers, setWorkers] = useState(false);
  const shared = many || workers;

  return (
    <div className="dp-sizer">
      <div className="dp-sizer__ask">
        <Choice label="ToolJet instances" value={many} onChange={setMany} options={[[false, 'One'], [true, 'More than one']]} />
        <Choice label="Workflow jobs run" value={workers} onChange={setWorkers} options={[[false, 'In the ToolJet server'], [true, 'In separate workers']]} />
      </div>
      <div className="dp-sizer__parts" data-count={workers ? 4 : 3}>
        <Part icon={<Art name="logo" size={20} />} title="ToolJet server" count={many ? '2 or more' : undefined} tag="Required" state="on" specs={SERVER} stack={many}>
          {many ? 'Each instance serves' : 'Serves'} your applications and the API
          {workers ? '.' : <>, and runs workflow jobs too, with <code>WORKER=true</code>.</>}
        </Part>
        {workers && (
          <Part icon={<Workflow size={18} />} title="Workers" count="1 or more" tag="Required" state="on" stack>
            The same ToolJet image with <code>WORKER=true</code> and no ports. Workers only run workflow jobs.
          </Part>
        )}
        <Part icon={<Database size={18} />} title="PostgreSQL 16" tag="Required" state="on" specs={POSTGRES}>
          Holds your applications, users and settings, and the tables you create in ToolJet Database.
        </Part>
        <Part icon={<Layers size={18} />} title={shared ? 'Redis 7' : 'Redis'} tag={shared ? 'Required' : 'Built in'} state={shared ? 'on' : 'built-in'} specs={shared ? REDIS : undefined}>
          {shared
            ? <>Shared by every container to coordinate workflow jobs. Turn on persistence (AOF) and set <code>maxmemory-policy</code> to <code>noeviction</code>.</>
            : 'With one ToolJet container, ToolJet uses the Redis built into its image, so there’s nothing to set up.'}
        </Part>
      </div>
    </div>
  );
}

const HOSTS = [
  ['ok', 'Supported', <Monitor size={18} />, 'Linux on x86-64', 'Any 64-bit x86 Linux machine. On a virtual machine, use Ubuntu 22.04 or later.'],
  ['no', 'Not supported', <Monitor size={18} />, 'Linux on arm64', 'ToolJet doesn’t run on arm64 processors.'],
  ['partly', 'Through WSL2 or a VM', <Monitor size={18} />, 'Windows', 'ToolJet is built for Linux. On Windows, run it in Windows Subsystem for Linux 2 (WSL2) or in a Linux virtual machine.'],
  ['ok', 'Supported', <ShipWheel size={18} />, 'Kubernetes', 'Your cluster needs at least one node with the ToolJet server’s resources.'],
];
const MARK = { ok: CircleCheck, no: CircleX, partly: CircleAlert };

/** The operating systems and platforms ToolJet runs on, and the ones it doesn't. */
export function Hosts() {
  return (
    <div className="dp-hosts">
      {HOSTS.map(([state, status, icon, title, text]) => {
        const Mark = MARK[state];
        return (
          <div key={title} className="dp-host" data-state={state}>
            <span className="dp-need__head"><i>{icon}</i><b>{title}</b></span>
            <small className="dp-host__status"><Mark size={13} aria-hidden="true" />{status}</small>
            <p>{text}</p>
          </div>
        );
      })}
    </div>
  );
}
