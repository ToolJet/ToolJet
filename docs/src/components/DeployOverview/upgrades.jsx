import React, { useEffect, useState } from 'react';
import Link from '@docusaurus/Link';
import { ArrowRight, Check, Clock, DatabaseBackup, Flag, Layers, RotateCcw, Rocket, Workflow, X } from 'lucide-react';
import { useVersionedHref } from '@site/src/components/DocBlocks';
import { Field, Output } from './kit';
import { PlatformMap, Workers, database, tooljet } from './platforms';
import './upgrades.css';

/* The Migrations & Upgrades pages: the path from your version to the latest LTS, what changes
   in each version, the workflow engine move, PostgreSQL 13 to 16 on each cloud, and rollback. */

/** `code` and **bold** in a plain string, for text passed in props. */
const fmt = (text) => String(text).split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) => {
  if (part.startsWith('`') && part.endsWith('`') && part.length > 1) return <code key={i}>{part.slice(1, -1)}</code>;
  if (part.startsWith('**') && part.endsWith('**') && part.length > 3) return <b key={i}>{part.slice(2, -2)}</b>;
  return part;
});

/** A link to a doc page, with the version in its path, or to a heading on this page. */
function DocLink({ to, className, children }) {
  const href = useVersionedHref(to.startsWith('#') ? '/' : to);
  if (to.startsWith('#')) return <a className={className} href={to}>{children}</a>;
  return <Link className={className} to={href}>{children}</Link>;
}

function Radios({ id, label, options, value, onChange, column }) {
  return (
    <div className="dp-choice">
      {label && <span className="dp-choice__label" id={`up-${id}`}>{label}</span>}
      <span className="dp-choice__options" data-column={column || undefined} role="radiogroup" aria-labelledby={label ? `up-${id}` : undefined} aria-label={label ? undefined : id}>
        {options.map(([key, text]) => (
          <button key={key} type="button" role="radio" aria-checked={value === key} onClick={() => onChange(key)}>{text}</button>
        ))}
      </span>
    </div>
  );
}

function Check1({ checked, onChange, children }) {
  return (
    <label className="pm-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

/* ======================================================================
   From your version to the latest LTS
   ====================================================================== */

const FROM = [
  ['pre', 'Earlier than v2.23.0-ee2.10.2'],
  ['v2', 'v2.23.0-ee2.10.2, or a later 2.x'],
  ['v3', 'v3.0 to v3.15'],
  ['v316', 'v3.16 to v3.20.36'],
  ['v320', 'v3.20.37, or a later 3.x'],
  ['v4', 'An earlier v4'],
];
const RANK = Object.fromEntries(FROM.map(([id], i) => [id, i]));

const PLATFORMS = [
  ['docker', 'Docker Compose', '/docs/setup/docker'],
  ['ami', 'AWS AMI', '/docs/setup/ami'],
  ['ecs', 'AWS ECS', '/docs/setup/ecs'],
  ['digitalocean', 'DigitalOcean', '/docs/setup/digitalocean'],
  ['google-cloud-run', 'Google Cloud Run', '/docs/setup/google-cloud-run'],
  ['azure-container', 'Azure Container Apps', '/docs/setup/azure-container'],
  ['kubernetes', 'Kubernetes', '/docs/setup/kubernetes'],
  ['helm', 'Helm', '/docs/setup/helm'],
  ['kubernetes-gke', 'Kubernetes on GKE', '/docs/setup/kubernetes-gke'],
  ['kubernetes-aks', 'Kubernetes on AKS', '/docs/setup/kubernetes-aks'],
  ['kubernetes-eks', 'Kubernetes on EKS', '/docs/setup/kubernetes-eks'],
  ['openshift', 'OpenShift', '/docs/setup/openshift'],
];
const ICON = { 'kubernetes-gke': 'kubernetes', 'kubernetes-aks': 'kubernetes', 'kubernetes-eks': 'kubernetes' };
const UPGRADE_ANCHOR = '#upgrading-to-the-latest-lts-version';

/** Asks which version you run and what you use, then lists every stop on the way to the latest LTS. */
export function UpgradePath() {
  const [from, setFrom] = useState('v320');
  const [workflows, setWorkflows] = useState(true);
  const [gitsync, setGitsync] = useState(false);
  const [pg13, setPg13] = useState(false);
  const [platform, setPlatform] = useState('docker');
  const r = RANK[from];
  const [, platformName, platformTo] = PLATFORMS.find(([id]) => id === platform);

  const reads = [];
  if (r <= RANK.v2) reads.push(['ToolJet 3.0 Migration Guide', '/docs/setup/upgrade-to-v3/', 'Breaking changes to apps, and ToolJet Database becomes required.']);
  if (r <= RANK.v3) reads.push(['ToolJet 3.16 Migration Guide', '/docs/setup/upgrade-to-v3.16/', 'App builder layout changes, and audit log retention.']);
  if (r <= RANK.v316 && workflows) reads.push(['Migrating Workflows from Temporal to BullMQ', '/docs/setup/workflow-temporal-to-bullmq-migration/', 'From v3.20.37, workflows run on Redis instead of a Temporal server.']);
  if (r <= RANK.v320) {
    reads.push(gitsync
      ? ['ToolJet v4 Migration Guide', '/docs/setup/upgrade-to-v4/#gitsync', 'Breaking changes. For GitSync, you connect through a GitHub or GitLab app, to a new repository.']
      : ['ToolJet v4 Migration Guide', '/docs/setup/upgrade-to-v4/', 'Breaking changes to environments, GitSync, mobile auto layout and RunJS.']);
  }

  const stops = [
    from === 'pre' && {
      id: 'first', kind: 'must', icon: <Flag size={15} />, title: 'Upgrade to v2.23.0-ee2.10.2 first',
      body: <p>Versions before it can’t move to the LTS directly. Upgrade to <code>v2.23.0-ee2.10.2</code>, make sure it runs, then carry on from here.</p>,
    },
    {
      id: 'backup', icon: <DatabaseBackup size={15} />, title: 'Back up both databases',
      body: <p>Back up <code>PG_DB</code>, with your apps, users and settings, and <code>TOOLJET_DB</code>, with your ToolJet Database tables. Try the upgrade on a staging copy first, if you can.</p>,
    },
    {
      id: 'read', icon: <Check size={15} />, title: reads.length ? `Read ${reads.length === 1 ? 'one guide' : `${reads.length} guides`} before you upgrade` : 'Nothing to read first',
      body: reads.length ? (
        <ul className="up-path__reads">
          {reads.map(([title, to, why]) => (
            <li key={to}><DocLink to={to}>{title} <ArrowRight size={13} aria-hidden="true" /></DocLink><span>{why}</span></li>
          ))}
        </ul>
      ) : <p>You’re already on v4, so there’s no migration guide for this upgrade.</p>,
    },
    {
      id: 'upgrade', icon: <Rocket size={15} />, title: 'Upgrade ToolJet',
      body: (
        <>
          <p>{platform === 'ami'
            ? 'Launch a new instance from the newer AMI, and give it the old instance’s .env.'
            : 'Point your deployment at the new LTS image tag, and restart it. ToolJet updates its databases as it starts.'}</p>
          <span className="up-path__select">
            <select value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Where you run ToolJet">
              {PLATFORMS.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
            <DocLink to={platformTo + UPGRADE_ANCHOR}>Upgrade on {platformName} <ArrowRight size={13} aria-hidden="true" /></DocLink>
          </span>
        </>
      ),
    },
    pg13 && {
      id: 'pg', kind: 'later', icon: <Layers size={15} />, title: 'Move to PostgreSQL 16, as its own change',
      body: (
        <>
          <p>ToolJet v4 still runs on PostgreSQL 13, but PostgreSQL 13 reached its end of life in November 2025. Upgrade the database separately, before or after ToolJet, so you change one thing at a time.</p>
          <span className="up-path__links">
            <DocLink to="/docs/setup/postgresql-13-16/aws/overview/">On AWS</DocLink>
            <DocLink to="/docs/setup/postgresql-13-16/azure/overview/">On Azure</DocLink>
            <DocLink to="/docs/setup/postgresql-13-16/gcp/overview/">On Google Cloud</DocLink>
            <DocLink to="/docs/setup/docker#docker-backup-only-for-in-built-postgresql">In Docker Compose</DocLink>
          </span>
        </>
      ),
    },
  ].filter(Boolean);

  return (
    <div className="po-map dp-build up-path">
      <div className="up-path__ask">
        <Radios id="from" label="The version you run now" options={FROM} value={from} onChange={setFrom} column />
        <div className="dp-choice">
          <span className="dp-choice__label">You use</span>
          <span className="up-path__checks">
            {r <= RANK.v316 && <Check1 checked={workflows} onChange={setWorkflows}>Workflows</Check1>}
            {r <= RANK.v320 && <Check1 checked={gitsync} onChange={setGitsync}>GitSync</Check1>}
            <Check1 checked={pg13} onChange={setPg13}>PostgreSQL 13</Check1>
          </span>
        </div>
      </div>
      <ol className="up-path__stops" aria-live="polite">
        {stops.map((s, i) => (
          <li key={s.id} data-kind={s.kind || undefined}>
            <span className="up-path__dot">{s.icon}</span>
            <b><small>{s.kind === 'must' ? 'Required' : s.kind === 'later' ? 'Recommended' : `Step ${i + 1 - (stops[0].kind === 'must' ? 1 : 0)}`}</small>{s.title}</b>
            {s.body}
          </li>
        ))}
        <li data-kind="end"><span className="up-path__dot"><Check size={15} /></span><b>On the latest v4 LTS</b></li>
      </ol>
    </div>
  );
}

/** Every deployment guide's upgrade steps, as a grid of links. */
export function UpgradeLinks() {
  return (
    <div className="up-links">
      {PLATFORMS.map(([id, name, to]) => (
        <DocLink key={id} to={to + UPGRADE_ANCHOR} className="dp-platform">
          <img src={`/img/setup/icons/${ICON[id] || id}.svg`} alt="" width="24" height="24" />
          <b>{name}</b>
          <ArrowRight size={14} aria-hidden="true" />
        </DocLink>
      ))}
    </div>
  );
}

/* ======================================================================
   What changes in a version
   ====================================================================== */

const IMPACT = { high: 'High impact', medium: 'Medium impact', low: 'Low impact' };

/** How something behaved before, and how it behaves now, side by side. */
export function Shift({ before, after, from = 'Previous LTS', to = 'ToolJet v4', impact }) {
  return (
    <div className="up-shift">
      {impact && <span className="up-shift__impact" data-impact={impact}>{IMPACT[impact]}</span>}
      <div className="up-shift__cols">
        <div className="up-shift__col"><small>{from}</small><p>{fmt(before)}</p></div>
        <span className="up-shift__arrow" aria-hidden="true"><ArrowRight size={16} /></span>
        <div className="up-shift__col" data-now><small>{to}</small><p>{fmt(after)}</p></div>
      </div>
    </div>
  );
}

/** Two code samples: the first stops working, the second replaces it. */
export function Swap({ children, bad = 'No longer works', good = 'Use instead' }) {
  const [first, second] = React.Children.toArray(children);
  return (
    <div className="up-swap">
      <div data-bad><span><X size={13} aria-hidden="true" />{bad}</span>{first}</div>
      <div data-good><span><Check size={13} aria-hidden="true" />{good}</span>{second}</div>
    </div>
  );
}

/**
 * A list to tick off, kept in this browser so you can come back to it.
 * `items` are [key, text, link to a heading or page].
 */
export function Checklist({ id, items, title = 'Your checklist' }) {
  const store = `tj-docs-checklist-${id}`;
  const [done, setDone] = useState({});
  useEffect(() => {
    try { setDone(JSON.parse(localStorage.getItem(store)) || {}); } catch (e) { /* nothing saved yet */ }
  }, [store]);
  const save = (next) => {
    setDone(next);
    try { localStorage.setItem(store, JSON.stringify(next)); } catch (e) { /* private browsing */ }
  };
  const count = items.filter(([key]) => done[key]).length;
  return (
    <div className="up-check">
      <div className="up-check__head">
        <b>{title}</b>
        <span className="up-check__count">{count} of {items.length} done</span>
        {count > 0 && (
          <button type="button" className="up-check__reset" onClick={() => save({})}><RotateCcw size={12} aria-hidden="true" />Reset</button>
        )}
      </div>
      <span className="up-check__bar" aria-hidden="true"><i style={{ width: `${(count / items.length) * 100}%` }} /></span>
      <ul>
        {items.map(([key, text, to]) => (
          <li key={key} data-done={done[key] || undefined}>
            <label>
              <input type="checkbox" checked={Boolean(done[key])} onChange={(e) => save({ ...done, [key]: e.target.checked })} />
              <span>{fmt(text)}</span>
            </label>
            {to && <DocLink to={to} className="up-check__more">Details</DocLink>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ======================================================================
   Workflows: Temporal before v3.20.37, BullMQ after
   ====================================================================== */

const ENGINE_MAP = {
  tabs: [['temporal', 'Before: Temporal'], ['bullmq', 'From v3.20.37: BullMQ']],
  view: (tab) => (tab === 'temporal' ? {
    flow: [
      tooljet({ sub: 'Serves the app', chips: null, say: 'The ToolJet server serves the app, and hands workflow schedules to the Temporal server.' }),
      { frame: 'Temporal', items: [
        { id: 'temporal', icon: <Clock size={18} />, title: 'Temporal server', sub: 'Port 7233', say: 'A separate Temporal server, at TEMPORAL_SERVER_ADDRESS, kept track of scheduled workflow runs.' },
        { id: 'tworker', icon: <Workflow size={18} />, title: 'Workflow worker', sub: 'A second ToolJet', say: 'A second ToolJet container with WORKFLOW_WORKER=true took runs from Temporal and ran them.' },
      ] },
      database('PostgreSQL', 'Workflows and schedules', 'PostgreSQL holds your workflows and their schedules.'),
    ],
    facts: [['Extra services', 'A Temporal server and a workflow worker'], ['Settings', 'Four Temporal variables'], ['Versions', 'Before v3.20.37']],
  } : {
    flow: [
      { frame: 'Your deployment', items: [
        tooljet({ sub: 'WORKER=true', chips: ['Server', 'Workflows'], say: 'With WORKER=true, the ToolJet container runs workflows itself. To scale out, run more containers with WORKER=true as workers.' }),
        { id: 'redis', icon: <Layers size={18} />, title: 'Redis', sub: 'Built in, or shared', chips: ['Schedules', 'Runs'], say: 'BullMQ keeps two queues in Redis: workflow-schedule-queue for scheduled triggers, and workflow-execution-queue for runs. The image has Redis built in; more than one container needs a shared one.' },
      ] },
      database('PostgreSQL', 'Workflows and schedules', 'PostgreSQL holds your workflows and their schedules. Each time a worker starts, ToolJet loads every active schedule from it into Redis, so no schedule is lost in a deployment.'),
    ],
    facts: [['Extra services', 'None, or one shared Redis'], ['Settings', 'WORKER=true, and REDIS_HOST for a shared Redis'], ['Versions', 'v3.20.37 and later']],
  }),
};

/** The workflow engine before and after v3.20.37. */
export function EngineMap() {
  return <PlatformMap map={ENGINE_MAP} />;
}

const WORKER_PLATFORMS = [['docker', 'Docker Compose'], ['kubernetes', 'Kubernetes'], ['ecs', 'AWS ECS'], ['google-cloud-run', 'Google Cloud Run'], ['azure-container', 'Azure Container Apps']];

/** Where you run ToolJet, then how to run workflows there: in the container, or in workers with a shared Redis. */
export function WorkerPlanner() {
  const [platform, setPlatform] = useState('docker');
  return (
    <div className="up-workers">
      <Radios id="workers-platform" label="Where you run ToolJet" options={WORKER_PLATFORMS} value={platform} onChange={setPlatform} />
      <Workers key={platform} platform={platform} alone />
    </div>
  );
}

/* ======================================================================
   When something's wrong: pick what you see
   ====================================================================== */

/** One thing you might see, with what to do about it. Goes inside `Symptoms`. */
export function Symptom({ children }) {
  return <div className="up-sym__panel">{children}</div>;
}

/** A list of symptoms: pick one to see its causes and fixes. */
export function Symptoms({ children }) {
  const items = React.Children.toArray(children).filter((c) => c?.props?.title);
  const [at, setAt] = useState(0);
  return (
    <div className="up-sym">
      <div className="up-sym__list" role="tablist" aria-label="What you see">
        {items.map((item, i) => (
          <button key={item.props.title} type="button" role="tab" aria-selected={i === at} onClick={() => setAt(i)}>
            <b>{item.props.title}</b>
            {item.props.error && <code>{item.props.error}</code>}
          </button>
        ))}
      </div>
      <div className="up-sym__body" role="tabpanel" key={at}>{items[at]}</div>
    </div>
  );
}

/* ======================================================================
   PostgreSQL 13 to 16: the commands, with your names in them
   ====================================================================== */

const NAME_OK = /^[a-z][a-z0-9-]*$/;

const CLOUDS = {
  aws: {
    fields: (mode) => [
      ['prod', 'Production DB instance', 'tooljet-db', 3],
      ...(mode === 'test' ? [['test', 'Name for the test copy', 'tooljet-db-pg16-test', 3], ['klass', 'Test copy’s instance class', 'db.t3.medium', 2]] : []),
      ['version', 'PostgreSQL version', '16.9', mode === 'test' ? 2 : 3],
      ['group', 'Parameter group', '', mode === 'test' ? 2 : 6, 'Only if you use a custom one'],
    ],
    steps: (mode) => (mode === 'test'
      ? [['Snapshot', 'Snapshot the production database. Production keeps running.'], ['Copy', 'Restore the snapshot as a new, private test instance.'], ['Upgrade the copy', 'Upgrade the test copy to PostgreSQL 16, and check its version.']]
      : [['Snapshot', 'Snapshot the database, so you can restore it if you need to.'], ['Upgrade', 'Upgrade it to PostgreSQL 16. ToolJet can’t reach it until it’s done.'], ['Check', 'Check the version and the status.']]),
    cli: (mode, v) => {
      const target = mode === 'test' ? v.test : v.prod;
      const group = v.group ? [`  --db-parameter-group-name ${v.group} \\`] : [];
      return [
        '# 1. Snapshot the production database',
        `SNAPSHOT=${v.prod}-pre-pg16-$(date +%Y%m%d-%H%M)`,
        'aws rds create-db-snapshot \\',
        `  --db-instance-identifier ${v.prod} \\`,
        '  --db-snapshot-identifier "$SNAPSHOT"',
        'aws rds wait db-snapshot-available --db-snapshot-identifier "$SNAPSHOT"',
        '',
        ...(mode === 'test' ? [
          '# 2. Restore it as a private test copy. Add --db-subnet-group-name and',
          '#    --vpc-security-group-ids to match production.',
          'aws rds restore-db-instance-from-db-snapshot \\',
          `  --db-instance-identifier ${v.test} \\`,
          '  --db-snapshot-identifier "$SNAPSHOT" \\',
          `  --db-instance-class ${v.klass} \\`,
          '  --no-publicly-accessible',
          `aws rds wait db-instance-available --db-instance-identifier ${v.test}`,
          '',
          `# 3. Upgrade the test copy to PostgreSQL ${v.version}`,
        ] : [`# 2. Upgrade to PostgreSQL ${v.version}`]),
        'aws rds modify-db-instance \\',
        `  --db-instance-identifier ${target} \\`,
        `  --engine-version ${v.version} \\`,
        '  --allow-major-version-upgrade \\',
        ...group,
        '  --apply-immediately',
        '',
        `# ${mode === 'test' ? 4 : 3}. Run until it shows "available" and ${v.version}`,
        `aws rds describe-db-instances --db-instance-identifier ${target} \\`,
        "  --query 'DBInstances[0].[DBInstanceStatus,EngineVersion]' --output text",
      ].join('\n');
    },
  },
  azure: {
    fields: (mode) => [
      ['rg', 'Resource group', 'tooljet-rg', 3],
      ['prod', 'Production server', 'tooljet-db', 3],
      ...(mode === 'test' ? [['test', 'Name for the test copy', 'tooljet-db-pg16-test', 3], ['time', 'Restore point (UTC)', '', 3, 'Empty means now']] : []),
    ],
    steps: (mode) => (mode === 'test'
      ? [['Restore a copy', 'Restore production, as it is now or at a point in time, as a new test server.'], ['Upgrade the copy', 'Upgrade the test copy to PostgreSQL 16.'], ['Check', 'Check its version and state.']]
      : [['Back up', 'Take an on-demand backup. The upgrade also takes one just before it starts.'], ['Upgrade', 'Upgrade the server to PostgreSQL 16. It can’t be rolled back.'], ['Check', 'Check its version and state.']]),
    cli: (mode, v) => {
      const target = mode === 'test' ? v.test : v.prod;
      return [
        ...(mode === 'test' ? [
          '# 1. Restore production as a test copy',
          'az postgres flexible-server restore \\',
          `  --resource-group ${v.rg} \\`,
          `  --name ${v.test} \\`,
          `  --source-server ${v.prod}${v.time ? ' \\' : ''}`,
          ...(v.time ? [`  --restore-time "${v.time}"`] : []),
        ] : [
          '# 1. Take an on-demand backup',
          'az postgres flexible-server backup create \\',
          `  --resource-group ${v.rg} \\`,
          `  --server-name ${v.prod} \\`,
          '  --name pre-pg16-$(date +%Y%m%d-%H%M)',
        ]),
        '',
        `# 2. Upgrade ${mode === 'test' ? 'the test copy ' : ''}to PostgreSQL 16`,
        'az postgres flexible-server upgrade \\',
        `  --resource-group ${v.rg} \\`,
        `  --name ${target} \\`,
        '  --version 16',
        '',
        '# 3. Check the version and state',
        'az postgres flexible-server show \\',
        `  --resource-group ${v.rg} \\`,
        `  --name ${target} \\`,
        '  --query "{state:state, version:version}"',
      ].join('\n');
    },
  },
  gcp: {
    fields: (mode) => [
      ['prod', 'Production instance', 'tooljet-db', 3],
      ...(mode === 'test' ? [['test', 'Name for the test copy', 'tooljet-db-pg16-test', 3]] : []),
    ],
    steps: (mode) => (mode === 'test'
      ? [['Clone', 'Clone the production instance. Production keeps running.'], ['Upgrade the clone', 'Upgrade the clone to PostgreSQL 16.'], ['Check', 'Check its version and state.']]
      : [['Back up', 'Take an on-demand backup. Cloud SQL also takes one before it upgrades.'], ['Upgrade', 'Upgrade the instance to PostgreSQL 16.'], ['Check', 'Check its version and state.']]),
    cli: (mode, v) => {
      const target = mode === 'test' ? v.test : v.prod;
      return [
        ...(mode === 'test'
          ? ['# 1. Clone production as a test copy', `gcloud sql instances clone ${v.prod} ${v.test}`]
          : ['# 1. Take an on-demand backup', `gcloud sql backups create --instance=${v.prod} \\`, '  --description="Before the PostgreSQL 16 upgrade"']),
        '',
        `# 2. Upgrade ${mode === 'test' ? 'the test copy ' : ''}to PostgreSQL 16`,
        `gcloud sql instances patch ${target} --database-version=POSTGRES_16`,
        '',
        '# 3. Check the version and state',
        `gcloud sql instances describe ${target} \\`,
        '  --format="value(databaseVersion,state)"',
      ].join('\n');
    },
  },
};

/**
 * The CLI commands for PostgreSQL 13 to 16, with your names filled in.
 * `mode="test"` upgrades a copy first; `mode="production"` upgrades the real database.
 */
export function PgPlan({ cloud = 'aws', mode = 'test' }) {
  const spec = CLOUDS[cloud];
  const fields = spec.fields(mode);
  const [v, setV] = useState(() => Object.fromEntries(fields.map(([key, , value]) => [key, value])));
  const set = (key) => (e) => setV({ ...v, [key]: e.target.value.trim() });
  const bad = (key) => ['prod', 'test', 'rg'].includes(key) && v[key] && !NAME_OK.test(v[key]) && !(key === 'rg' && /^[\w.()-]+$/.test(v[key]));
  const same = mode === 'test' && v.test && v.test === v.prod;
  const values = Object.fromEntries(fields.map(([key, , value]) => [key, v[key] || (key === 'group' || key === 'time' ? '' : value)]));
  return (
    <div className="dp-build pm-build up-plan">
      <ol className="dp-steps up-plan__steps">
        {spec.steps(mode).map(([title, text], i) => <li key={title}><b><span>{i + 1}</span>{title}</b><small>{text}</small></li>)}
      </ol>
      <div className="pm-form">
        {fields.map(([key, label, , span, hint]) => (
          <Field key={key} label={label} span={span} hint={bad(key) ? 'Lowercase letters, numbers and dashes' : key === 'test' && same ? 'Use a different name' : hint} bad={bad(key) || (key === 'test' && same)}>
            <input value={v[key]} onChange={set(key)} placeholder={key === 'time' ? '2026-12-30T09:00:00Z' : key === 'group' ? 'tooljet-pg16' : undefined} spellCheck={false} data-bad={bad(key) || (key === 'test' && same) || undefined} />
          </Field>
        ))}
      </div>
      <Output label={mode === 'test' ? 'Upgrade a test copy' : 'Upgrade production'} text={spec.cli(mode, values)} lang="bash" />
    </div>
  );
}

/* ======================================================================
   What ToolJet needs after the upgrade, on each platform
   ====================================================================== */

const RDS_BUNDLE = '/home/appuser/certs/global-bundle.pem';
const READY = 'TOOLJET APPLICATION STARTED SUCCESSFULLY';

const CONNECT = {
  docker: { label: 'Add to .env', apply: 'docker compose up -d' },
  ami: { label: 'Add to ~/app/.env', bundle: '/home/ubuntu/certs/global-bundle.pem', apply: 'cd ~/app && ./setup_app' },
  ecs: { label: 'Add to the ToolJet container’s environment variables', json: true, apply: '# After you register the new task definition revision:\naws ecs update-service \\\n  --cluster <your-cluster> \\\n  --service <your-service> \\\n  --task-definition <task-family> \\\n  --force-new-deployment' },
  kube: { label: 'Add under stringData in tooljet-secret.yaml', kube: true, apply: 'kubectl apply -f tooljet-secret.yaml\nkubectl rollout restart deployment/tooljet' },
  'azure-container': { label: 'The ToolJet container', apply: 'az containerapp update \\\n  --name <your-app> \\\n  --resource-group <your-resource-group> \\\n  --container-name <tooljet-container> \\\n  --set-env-vars PGSSLMODE=require' },
};

const CHECK = {
  docker: `docker compose logs tooljet | grep "${READY}"`,
  ami: `sudo journalctl -u nest | grep "${READY}"`,
  ecs: `aws logs filter-log-events \\\n  --log-group-name <your-log-group> \\\n  --filter-pattern '"${READY}"'`,
  kube: `kubectl logs deployment/tooljet | grep "${READY}"`,
  'azure-container': `az containerapp logs show \\\n  --name <your-app> \\\n  --resource-group <your-resource-group> \\\n  --container <tooljet-container> \\\n  --tail 300 | grep "${READY}"`,
  'google-cloud-run': `gcloud logging read \\\n  'resource.type="cloud_run_revision" AND textPayload:"${READY}"' \\\n  --limit 1 --freshness 1h`,
};
CHECK.helm = CHECK.kube;

const yamlLine = ([k, value]) => `  ${k}: ${JSON.stringify(value)}`;

/**
 * The variables ToolJet needs to connect to the upgraded database, in the format your
 * platform uses, and how to apply them. `cloud` decides the variables.
 */
export function PgConnect({ cloud = 'aws', platform = 'docker' }) {
  const kube = ['kubernetes', 'kubernetes-eks', 'kubernetes-aks', 'kubernetes-gke', 'helm'].includes(platform);
  const cfg = CONNECT[kube ? 'kube' : platform] || CONNECT.docker;
  const [format, setFormat] = useState(platform === 'helm' ? 'helm' : 'manifest');
  const entries = cloud === 'aws'
    ? [['PGSSLMODE', 'require'], ['NODE_EXTRA_CA_CERTS', cfg.bundle || RDS_BUNDLE]]
    : [['PGSSLMODE', 'require']];
  const helm = kube && format === 'helm';

  let text;
  if (helm) text = ['env:', ...entries.map(yamlLine)].join('\n');
  else if (cfg.kube) text = entries.map(yamlLine).join('\n');
  else if (cfg.json) text = entries.map(([k, value]) => `{ "name": "${k}", "value": "${value}" }`).join(',\n');
  else text = entries.map(([k, value]) => `${k}=${value}`).join('\n');

  const apply = helm
    ? 'helm upgrade tooljet tooljet/tooljet -f values.yaml\n# The chart doesn’t restart pods when only the Secret changes:\nkubectl rollout restart deployment/tooljet deployment/tooljet-worker-deployment'
    : cfg.apply;
  const formatChoice = kube && (
    <span className="dp-choice__options pm-format" role="radiogroup" aria-label="How you deployed">
      {[['manifest', 'Manifests'], ['helm', 'Helm']].map(([id, label]) => (
        <button key={id} type="button" role="radio" aria-checked={format === id} onClick={() => setFormat(id)}>{label}</button>
      ))}
    </span>
  );

  return (
    <div className="dp-build pm-build up-connect">
      <Output label={helm ? 'Add to values.yaml' : cfg.label} text={text} lang={cfg.kube || helm ? 'yaml' : cfg.json ? 'json' : 'env'}>{formatChoice}</Output>
      <Output label="Apply it" text={apply} lang="bash" />
      <Output label="Check that ToolJet started" text={CHECK[kube ? 'kube' : platform] || CHECK.docker} lang="bash" />
    </div>
  );
}

const CHECK_TABS = {
  docker: 'Docker Compose', ami: 'AWS AMI', ecs: 'AWS ECS', kube: 'Kubernetes', 'azure-container': 'Azure Container Apps', 'google-cloud-run': 'Google Cloud Run',
};

/** The command that shows ToolJet started, for each platform you name. */
export function StartCheck({ platforms = ['docker', 'kube'] }) {
  const [at, setAt] = useState(platforms[0]);
  return (
    <div className="up-startcheck">
      <Radios id="startcheck" options={platforms.map((p) => [p, CHECK_TABS[p]])} value={at} onChange={setAt} />
      <Output label="Look for the line that says ToolJet started" text={CHECK[at]} lang="bash" />
    </div>
  );
}

/* ======================================================================
   Rolling ToolJet back
   ====================================================================== */

const DBS = [['rds', 'Amazon RDS'], ['azure', 'Azure Database'], ['cloudsql', 'Cloud SQL'], ['container', 'In a container']];
const RUNS = [['compose', 'Docker Compose'], ['kube', 'Kubernetes'], ['helm', 'Helm'], ['ecs', 'AWS ECS']];

const BEFORE = {
  rds: ['SNAPSHOT=tooljet-db-pre-upgrade-$(date +%Y%m%d-%H%M)', 'aws rds create-db-snapshot \\', '  --db-instance-identifier tooljet-db \\', '  --db-snapshot-identifier "$SNAPSHOT"', 'aws rds wait db-snapshot-available --db-snapshot-identifier "$SNAPSHOT"', 'echo "$SNAPSHOT"   # note it down'],
  azure: ['az postgres flexible-server backup create \\', '  --resource-group tooljet-rg \\', '  --server-name tooljet-db \\', '  --name pre-upgrade-$(date +%Y%m%d-%H%M)', 'date -u +%Y-%m-%dT%H:%M:%SZ   # note the time down'],
  cloudsql: ['gcloud sql backups create --instance=tooljet-db \\', '  --description="Before the ToolJet upgrade"'],
  container: ['# Back up both databases with pg_dump, as in the Docker guide:', '# /docs/setup/docker#docker-backup-only-for-in-built-postgresql'],
};

const STOP = {
  compose: 'docker compose stop tooljet   # and tooljet-worker, if you run workers',
  kube: 'kubectl scale deployment tooljet --replicas=0   # and tooljet-worker, if you run workers',
  helm: 'kubectl scale deployment tooljet tooljet-worker-deployment --replicas=0',
  ecs: 'aws ecs update-service --cluster <your-cluster> --service <your-service> --desired-count 0',
};

const RESTORE = {
  rds: ['aws rds restore-db-instance-from-db-snapshot \\', '  --db-instance-identifier tooljet-db-restored \\', '  --db-snapshot-identifier <snapshot-you-noted>', 'aws rds wait db-instance-available --db-instance-identifier tooljet-db-restored'],
  azure: ['az postgres flexible-server restore \\', '  --resource-group tooljet-rg \\', '  --name tooljet-db-restored \\', '  --source-server tooljet-db \\', '  --restore-time "<time-you-noted>"'],
  cloudsql: ['gcloud sql backups list --instance=tooljet-db', '# Restores onto the same instance, replacing its data:', 'gcloud sql backups restore <BACKUP_ID> --restore-instance=tooljet-db'],
  container: ['# Restore both databases with pg_restore, as in the Docker guide.'],
};

const START = {
  compose: ['# In docker-compose.yaml, set the image back to the version you noted:', '#   image: tooljet/tooljet:<previous-version>', 'docker compose up -d'],
  kube: ['kubectl set image deployment/tooljet tooljet=tooljet/tooljet:<previous-version>', 'kubectl scale deployment/tooljet --replicas=1'],
  helm: ['helm history tooljet', 'helm rollback tooljet <revision-before-the-upgrade>'],
  ecs: ['aws ecs update-service --cluster <your-cluster> --service <your-service> \\', '  --task-definition <task-family>:<revision-before-the-upgrade> \\', '  --desired-count 1 --force-new-deployment'],
};

/** Where your database and ToolJet run, then what to do before an upgrade, and to roll it back. */
export function RollbackPlanner() {
  const [db, setDb] = useState('rds');
  const [run, setRun] = useState('compose');
  const newHost = db === 'rds' || db === 'azure';
  const rollback = [
    '# 1. Stop ToolJet, so nothing writes to the database',
    STOP[run],
    '',
    `# 2. Restore the database${newHost ? ' to a new instance' : ''}`,
    ...RESTORE[db],
    '',
    newHost
      ? '# 3. Point PG_HOST, TOOLJET_DB_HOST and PGRST_DB_URI at the\n#    restored instance, then start the version you upgraded from'
      : '# 3. Start the version you upgraded from',
    ...START[run],
  ].join('\n');
  return (
    <div className="dp-build pm-build up-rollback">
      <div className="up-rollback__ask">
        <Radios id="rb-db" label="Your database" options={DBS} value={db} onChange={setDb} />
        <Radios id="rb-run" label="Where ToolJet runs" options={RUNS} value={run} onChange={setRun} />
      </div>
      <Output label="Before you upgrade: back up, and note the version you run" text={BEFORE[db].join('\n')} lang="bash" />
      <Output label="To roll back" text={rollback} lang="bash" />
    </div>
  );
}
