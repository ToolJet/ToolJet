import React, { useState } from 'react';
import Link from '@docusaurus/Link';
import { ArrowRight, Database, ExternalLink, KeyRound, Layers, Server, Sparkles } from 'lucide-react';
import { useVersionedHref } from '@site/src/components/DocBlocks';
import PlanBadge from '@site/src/components/PlanBadge';
import Art from '../Quickstart/ui/art';

/* ---------- 1. What you need ---------- */

const NEEDS = [
  {
    icon: <Art name="logo" size={20} />,
    title: 'ToolJet server',
    tag: 'Required',
    specs: [['CPU', '1 vCPU'], ['Memory', '4 GB'], ['Storage', '8 GiB or more'], ['System', 'Linux on x86-64, such as Ubuntu 22.04 or later']],
  },
  {
    icon: <Database size={18} />,
    title: 'PostgreSQL 16',
    tag: 'Required',
    specs: [['CPU', '2 vCPUs'], ['Memory', '8 GB'], ['Storage', '20 GB, growing with your data']],
  },
  {
    icon: <Layers size={18} />,
    title: 'Redis 7',
    tag: 'For more than one instance',
    optional: true,
    specs: [['CPU', '1 vCPU'], ['Memory', '512 MB, or 1 GB in production'], ['Storage', '1 GB']],
  },
];

/** The smallest machines each part of a deployment runs on. */
export function Requirements() {
  return (
    <div className="dp-needs">
      {NEEDS.map((need) => (
        <div key={need.title} className="dp-need" data-optional={need.optional || undefined}>
          <span className="dp-need__head"><i>{need.icon}</i><b>{need.title}</b></span>
          <small className="dp-need__tag">{need.tag}</small>
          <dl>
            {need.specs.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}
          </dl>
        </div>
      ))}
    </div>
  );
}

/* ---------- 3. Where to run it ---------- */

const AWS_MARKETPLACE = 'https://aws.amazon.com/marketplace/pp/prodview-fxjto27jkpqfg?sr=0-1&ref_=beagle&applicationId=AWSMPContessa';
const AZURE_MARKETPLACE = 'https://marketplace.microsoft.com/en-us/product/tooljetsolutioninc1679496832216.tooljet-vm?tab=Overview';

const GROUPS = [
  ['On a single server', 'Every part runs on one machine, which is the simplest place to start.', [
    ['docker', 'Docker Compose', '/docs/setup/docker'],
    ['ami', 'AWS AMI', '/docs/setup/ami'],
    ['digitalocean', 'DigitalOcean', '/docs/setup/digitalocean'],
  ]],
  ['As managed containers', 'Your cloud runs the containers for you, with no servers to look after.', [
    ['ecs', 'AWS ECS', '/docs/setup/ecs'],
    ['azure-container', 'Azure Container Apps', '/docs/setup/azure-container'],
    ['google-cloud-run', 'Google Cloud Run', '/docs/setup/google-cloud-run'],
  ]],
  ['On Kubernetes', 'For teams that already run Kubernetes and want to scale ToolJet across pods.', [
    ['kubernetes', 'Kubernetes', '/docs/setup/kubernetes'],
    ['helm', 'Helm', '/docs/setup/helm'],
    ['kubernetes', 'GKE', '/docs/setup/kubernetes-gke'],
    ['kubernetes', 'AKS', '/docs/setup/kubernetes-aks'],
    ['kubernetes', 'EKS', '/docs/setup/kubernetes-eks'],
    ['openshift', 'OpenShift', '/docs/setup/openshift'],
  ]],
  ['From a marketplace', 'Start from a ready-made listing, with the infrastructure set up for you.', [
    ['ecs', 'AWS Marketplace', AWS_MARKETPLACE],
    ['azure-marketplace', 'Azure Marketplace', AZURE_MARKETPLACE],
  ]],
];

function Platform({ icon, name, to }) {
  const href = useVersionedHref(to);
  const external = to.startsWith('http');
  const body = (
    <>
      <img src={`/img/setup/icons/${icon}.svg`} alt="" width="26" height="26" />
      <b>{name}</b>
      {external ? <ExternalLink size={13} aria-hidden="true" /> : <ArrowRight size={14} aria-hidden="true" />}
    </>
  );
  return external
    ? <a className="dp-platform" href={to} target="_blank" rel="noopener noreferrer">{body}</a>
    : <Link className="dp-platform" to={href}>{body}</Link>;
}

/** Every way to deploy ToolJet, grouped by what runs the containers. */
export function Platforms() {
  return (
    <div className="dp-platforms">
      {GROUPS.map(([title, text, items]) => (
        <section key={title} className="dp-group">
          <div className="dp-group__text"><b>{title}</b><span>{text}</span></div>
          <div className="dp-group__items">
            {items.map(([icon, name, to]) => <Platform key={name} icon={icon} name={name} to={to} />)}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ---------- 5. ToolJet AI ---------- */

const SETUPS = [
  {
    id: 'managed',
    label: 'ToolJet Managed AI Server',
    plan: 'self-hosted',
    ours: false,
    key: "ToolJet's LLM key",
    facts: [['Billing', 'ToolJet AI credits'], ['Leaves your network', 'Yes, to the ToolJet Managed AI Server'], ['To set up', 'Allow outbound access to ToolJet’s AI domains']],
    more: 'Use the ToolJet Managed AI Server',
    to: '/docs/setup/tooljet-ai/managed-with-self-hosted',
  },
  {
    id: 'byok',
    label: 'Your own LLM key',
    plan: 'enterprise',
    ours: false,
    key: 'Your LLM key',
    facts: [['Billing', 'Directly by your LLM provider'], ['Leaves your network', 'Yes, to the ToolJet Managed AI Server'], ['To set up', 'Add your LLM provider API key']],
    more: 'Bring your own LLM key',
    to: '/docs/setup/tooljet-ai/bring-your-own-key',
  },
  {
    id: 'own',
    label: 'Your own AI server',
    plan: 'enterprise',
    ours: true,
    key: 'Your LLM key',
    facts: [['Billing', 'Directly by your LLM provider'], ['Leaves your network', 'No'], ['To set up', 'Deploy the ToolJet AI server image']],
    more: 'Run your own AI server',
    to: '/docs/setup/tooljet-ai/tj-ai-enterprise',
  },
];

/** How an AI request travels in each setup, and how much of the way stays in your network. */
export function AiSetups() {
  const [pick, setPick] = useState(0);
  const setup = SETUPS[pick];
  const href = useVersionedHref(setup.to);
  return (
    <div className="po-map dp-ai">
      <div className="dp-ai__tabs" role="tablist" aria-label="ToolJet AI setups">
        {SETUPS.map((s, i) => (
          <button key={s.id} type="button" role="tab" aria-selected={i === pick} onClick={() => setPick(i)}>{s.label}</button>
        ))}
      </div>
      <div className="dp-ai__flow" data-ours={setup.ours || undefined} role="tabpanel" aria-label={setup.label}>
        <span className="dp-ai__net"><b>Your network</b></span>
        <span className="dp-ai__box"><i><Art name="logo" size={20} /></i><b>ToolJet</b><small>Your deployment</small></span>
        <span className="dp-ai__wire" aria-hidden="true" />
        <span className="dp-ai__box"><i><Sparkles size={18} /></i><b>AI server</b><small>{setup.ours ? 'Run by you' : 'Run by ToolJet'}</small></span>
        <span className="dp-ai__wire" aria-hidden="true" />
        <span className="dp-ai__box"><i><Server size={18} /></i><b>LLM provider</b><small><KeyRound size={12} /> {setup.key}</small></span>
      </div>
      <dl className="dp-ai__facts">
        {setup.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      <Link className="dp-ai__more" to={href}>{setup.more} <PlanBadge type={setup.plan} /> <ArrowRight size={14} aria-hidden="true" /></Link>
    </div>
  );
}

/* ---------- 6. Upgrading ---------- */

const UPGRADE = [
  ['Back up', 'Back up both databases, PG_DB and TOOLJET_DB.'],
  ['Change the version', 'Point your deployment at the new LTS image tag. On AWS AMI, launch a new instance from the new AMI.'],
  ['Start ToolJet', 'ToolJet updates its databases as it starts.'],
];

/** The three steps every upgrade follows, whatever you deploy on. */
export function UpgradeSteps() {
  return (
    <ol className="dp-steps">
      {UPGRADE.map(([title, text], i) => (
        <li key={title}><b><span>{i + 1}</span>{title}</b><small>{text}</small></li>
      ))}
    </ol>
  );
}
