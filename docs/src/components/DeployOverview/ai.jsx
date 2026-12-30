import React, { useState } from 'react';
import Link from '@docusaurus/Link';
import { ArrowRight, Bot, ExternalLink, Sparkles, Users } from 'lucide-react';
import { useVersionedHref } from '@site/src/components/DocBlocks';
import PlanBadge from '@site/src/components/PlanBadge';
import { Output } from './kit';
import { PlatformMap, tooljet } from './platforms';
import './ai.css';

/* The Setup ToolJet AI pages: where an AI request travels in each setup, which setup fits,
   and the variables that point ToolJet at an LLM key or at your own AI server. */

/* ======================================================================
   Where a request travels: the deployment map, with one view per setup
   ====================================================================== */

const BUILDER = { id: 'builder', icon: <Users size={18} />, title: 'App builder', sub: 'In your browser', say: 'You ask ToolJet AI for something in the app builder, such as a new app, a fix or a query.' };

const aiServer = (sub, say) => ({ id: 'ai', icon: <Sparkles size={18} />, title: 'AI server', sub, say });
const llm = (sub, say) => ({ id: 'llm', icon: <Bot size={18} />, title: 'LLM provider', sub, say });

const CLOUD_SAY = 'ToolJet Cloud sends the request, with the app’s metadata and schema, to the AI server. Your data source credentials and the data in them stay in ToolJet.';
const SELF_SAY = 'Your ToolJet sends the request, with the app’s metadata and schema, to the AI server. Your data source credentials and the data in them stay in your deployment.';

const SETUPS = {
  cloud: {
    label: 'ToolJet Cloud',
    flow: [
      BUILDER,
      { frame: 'ToolJet Cloud', items: [
        tooljet({ title: 'ToolJet', sub: 'Your workspace', chips: null, say: CLOUD_SAY }),
        aiServer('Run by ToolJet', 'The ToolJet Managed AI Server builds the prompt and talks to the LLM provider. On ToolJet Cloud, it’s already part of the platform.'),
      ] },
      llm('ToolJet’s API key', 'The LLM provider answers, using ToolJet’s API key. The tokens it uses come out of your workspace’s AI credits.'),
    ],
    facts: [['Billing', 'Your workspace’s AI credits'], ['Leaves your network', 'Not applicable: ToolJet Cloud is already hosted by ToolJet'], ['To set up', 'Nothing']],
  },
  managed: {
    label: 'Self-hosted, ToolJet’s key',
    flow: [
      BUILDER,
      { frame: 'Your network', items: [tooljet({ title: 'ToolJet', sub: 'Self-hosted', chips: null, say: SELF_SAY })] },
      { frame: 'Run by ToolJet', items: [aiServer('ToolJet Managed AI Server', 'The ToolJet Managed AI Server receives the request over HTTPS, builds the prompt and talks to the LLM provider.')] },
      llm('ToolJet’s API key', 'The LLM provider answers, using ToolJet’s API key. The tokens it uses come out of your instance’s AI credits.'),
    ],
    facts: [['Billing', 'Your instance’s AI credits'], ['Leaves your network', 'Yes, to the ToolJet Managed AI Server'], ['To set up', 'Allow outbound HTTPS to ToolJet’s AI domains']],
  },
  byok: {
    label: 'Your own LLM key',
    flow: [
      BUILDER,
      { frame: 'Your ToolJet', items: [tooljet({ title: 'ToolJet', sub: 'Cloud or self-hosted', chips: null, say: 'ToolJet sends the request, with the app’s metadata and schema, to the AI server. Your data source credentials and the data in them stay in ToolJet.' })] },
      { frame: 'Run by ToolJet', items: [aiServer('ToolJet Managed AI Server', 'The request still goes through the ToolJet Managed AI Server. Only the key it uses to call the LLM provider changes.')] },
      llm('Your API key', 'The LLM provider answers, using your API key, and bills your account directly. No ToolJet AI credits are used.'),
    ],
    facts: [['Billing', 'Directly by your LLM provider'], ['Leaves your network', 'Self-hosted: yes, to the ToolJet Managed AI Server'], ['To set up', 'Add your LLM provider’s API key']],
  },
  enterprise: {
    label: 'Your own AI server',
    flow: [
      BUILDER,
      { frame: 'Your network', items: [
        tooljet({ title: 'ToolJet', sub: 'Self-hosted', chips: null, say: 'Your ToolJet sends the request to the AI server at AI_SERVER_URL, inside your network.' }),
        aiServer('Run by you', 'You run the ToolJet AI server image in your own infrastructure, so no AI request ever reaches ToolJet.'),
      ] },
      llm('Your API key', 'Your AI server calls the LLM provider with your API key, and the provider bills your account directly.'),
    ],
    facts: [['Billing', 'Directly by your LLM provider'], ['Leaves your network', 'Only the calls your AI server makes to your LLM provider'], ['To set up', 'Deploy the AI server image, and set AI_SERVER_URL']],
  },
};

const ORDER = ['cloud', 'managed', 'byok', 'enterprise'];

const ALL_MAP = {
  tabs: ORDER.map((id) => [id, SETUPS[id].label]),
  view: (tab) => SETUPS[tab],
};

/** How an AI request travels: every setup on tabs, or just one with `setup`. */
export function AiRoute({ setup }) {
  if (setup) return <PlatformMap map={{ view: () => SETUPS[setup] }} />;
  return <PlatformMap map={ALL_MAP} />;
}

/* ======================================================================
   Which setup fits: two or three questions, then a recommendation
   ====================================================================== */

const RESULTS = {
  cloud: {
    title: 'ToolJet Managed AI Server on ToolJet Cloud',
    why: 'It’s already on. Every workspace on ToolJet Cloud can use ToolJet AI, billed in AI credits.',
    plans: [],
    to: '/docs/setup/tooljet-ai/managed-with-cloud',
  },
  managed: {
    title: 'ToolJet Managed AI Server on self-hosted ToolJet',
    why: 'The quickest way to use ToolJet AI on your own deployment: allow outbound HTTPS to ToolJet’s AI domains, and AI usage comes out of your instance’s AI credits.',
    plans: ['self-hosted'],
    to: '/docs/setup/tooljet-ai/managed-with-self-hosted',
  },
  byok: {
    title: 'Bring your own LLM key',
    why: 'Requests still go through the ToolJet Managed AI Server, but they use your key, so your LLM provider bills you directly and you see every request in its dashboard.',
    plans: ['enterprise'],
    to: '/docs/setup/tooljet-ai/bring-your-own-key',
  },
  enterprise: {
    title: 'ToolJet AI Enterprise',
    why: 'You run the AI server yourself, with your own LLM key, so no AI request ever reaches ToolJet. It needs your own key, since there’s no ToolJet key inside your network.',
    plans: ['enterprise', 'self-hosted'],
    to: '/docs/setup/tooljet-ai/tj-ai-enterprise',
  },
};

function Question({ id, label, options, value, onChange }) {
  return (
    <div className="dp-choice ai-q">
      <span className="dp-choice__label" id={`ai-q-${id}`}>{label}</span>
      <span className="dp-choice__options" role="radiogroup" aria-labelledby={`ai-q-${id}`}>
        {options.map(([key, text]) => (
          <button key={key} type="button" role="radio" aria-checked={value === key} onClick={() => onChange(key)}>{text}</button>
        ))}
      </span>
    </div>
  );
}

/** Asks where ToolJet runs and what may leave your network, then names the setup to use. */
export function AiPicker() {
  const [where, setWhere] = useState('self');
  const [stay, setStay] = useState('no');
  const [key, setKey] = useState('tooljet');

  const pick = where === 'cloud'
    ? (key === 'own' ? 'byok' : 'cloud')
    : stay === 'yes' ? 'enterprise' : key === 'own' ? 'byok' : 'managed';
  const result = RESULTS[pick];
  const href = useVersionedHref(result.to);

  return (
    <div className="po-map dp-build ai-pick">
      <div className="ai-pick__qs">
        <Question id="where" label="Where does ToolJet run?" value={where} onChange={setWhere}
          options={[['cloud', 'ToolJet Cloud'], ['self', 'On our own infrastructure']]} />
        {where === 'self' && (
          <Question id="stay" label="Must every AI request stay inside your network?" value={stay} onChange={setStay}
            options={[['no', 'No, it can go to ToolJet'], ['yes', 'Yes, nothing may leave']]} />
        )}
        {(where === 'cloud' || stay === 'no') && (
          <Question id="key" label="Whose LLM key should ToolJet use?" value={key} onChange={setKey}
            options={[['tooljet', 'ToolJet’s, billed in AI credits'], ['own', 'Our own provider account']]} />
        )}
      </div>
      <div className="ai-pick__result" key={pick} aria-live="polite">
        <span className="ai-pick__eyebrow">Use this setup</span>
        <b className="ai-pick__title">{result.title}</b>
        {result.plans.length > 0 && (
          <span className="ai-pick__plans">{result.plans.map((p) => <PlanBadge key={p} type={p} />)}</span>
        )}
        <p>{result.why}</p>
        <dl className="dp-ai__facts">
          {SETUPS[pick].facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
        <Link className="dp-ai__more" to={href}>Read the setup guide <ArrowRight size={14} aria-hidden="true" /></Link>
      </div>
    </div>
  );
}

/* ======================================================================
   The variables: an LLM key, or your own AI server
   ====================================================================== */

const PROVIDERS = [
  { id: 'anthropic', label: 'Anthropic', env: 'ANTHROPIC_API_KEY', where: 'Anthropic, as its guide explains', url: 'https://platform.claude.com/docs/en/api/overview#getting-api-keys' },
  { id: 'grok', label: 'Grok', env: 'GROK_API_KEY', where: 'the xAI console', url: 'https://console.x.ai' },
  { id: 'openai', label: 'OpenAI', env: 'OPENAI_API_KEY', where: 'the OpenAI platform', url: 'https://platform.openai.com/api-keys' },
  { id: 'openrouter', label: 'OpenRouter', env: 'OPENROUTER_API_KEY', where: 'openrouter.ai/keys', url: 'https://openrouter.ai/keys' },
];

const FORMATS = [['env', '.env'], ['kube', 'Kubernetes Secret'], ['helm', 'Helm values']];

const render = (format, entries) => {
  if (format === 'kube') {
    return ['# Add under stringData in your ToolJet Secret', ...entries.map(([k, v]) => (k === '#' ? `  # ${v}` : `  ${k}: ${JSON.stringify(v)}`))].join('\n');
  }
  if (format === 'helm') {
    return ['env:', ...entries.map(([k, v]) => (k === '#' ? `  # ${v}` : `  ${k}: ${JSON.stringify(v)}`))].join('\n');
  }
  return entries.map(([k, v]) => (k === '#' ? `# ${v}` : `${k}=${v}`)).join('\n');
};

/**
 * Builds the variables that set ToolJet's LLM key: `mode="byok"` for Bring Your Own Key,
 * `mode="enterprise"` to add the address of your own AI server.
 */
export function AiEnvBuilder({ mode = 'byok' }) {
  const [provider, setProvider] = useState('anthropic');
  const [server, setServer] = useState('');
  const [format, setFormat] = useState('env');
  const p = PROVIDERS.find((x) => x.id === provider);
  const enterprise = mode === 'enterprise';
  const serverBad = server.trim() !== '' && !/^https?:\/\/[^\s/]/.test(server.trim());

  const entries = [
    ...(enterprise ? [['#', 'Your own AI server'], ['AI_SERVER_URL', server.trim() || 'http://<your-ai-server>:3004']] : []),
    ['#', 'Your LLM provider and its API key'],
    ['LLM_PROVIDER', p.id],
    [p.env, `<your-${p.id}-api-key>`],
  ];

  return (
    <div className="dp-build ai-env">
      <div className="dp-choice">
        <span className="dp-choice__label" id={`ai-prov-${mode}`}>LLM provider</span>
        <span className="dp-choice__options" role="radiogroup" aria-labelledby={`ai-prov-${mode}`}>
          {PROVIDERS.map((x) => (
            <button key={x.id} type="button" role="radio" aria-checked={provider === x.id} onClick={() => setProvider(x.id)}>{x.label}</button>
          ))}
        </span>
      </div>
      {enterprise && (
        <label className="dp-field-row">
          <span className="dp-field-row__label">
            Your AI server’s address
            {serverBad ? <small data-bad>Start with http:// or https://</small> : <small>As ToolJet’s server reaches it, not <code>localhost</code></small>}
          </span>
          <input value={server} onChange={(e) => setServer(e.target.value)} placeholder="http://tooljet-ai.internal:3004" spellCheck={false} data-bad={serverBad || undefined} />
        </label>
      )}
      <Output label="Set on your ToolJet server" text={render(format, entries)} lang={format === 'env' ? 'env' : 'yaml'}>
        <span className="dp-choice__options pm-format" role="radiogroup" aria-label="Format">
          {FORMATS.map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={format === id} onClick={() => setFormat(id)}>{label}</button>
          ))}
        </span>
      </Output>
      <p className="pm-note">
        <span>
          Replace <code>{`<your-${p.id}-api-key>`}</code> with a key from{' '}
          <a href={p.url} target="_blank" rel="noopener noreferrer">{p.where} <ExternalLink size={11} aria-hidden="true" /></a>.
          {provider === 'openrouter' && <> With environment variables, ToolJet uses GPT-5 on OpenRouter: you can’t pick the model.</>}
        </span>
      </p>
    </div>
  );
}

/* ======================================================================
   The domains a self-hosted ToolJet reaches for ToolJet AI
   ====================================================================== */

const DOMAINS = [
  ['ai-server.tooljet.ai', 'The ToolJet Managed AI Server. It receives AI requests, such as app builds, AI chat and attachments.'],
  ['api-gateway.tooljet.ai', 'Routes AI requests to the LLM provider.'],
  ['python-server.tooljet.ai', 'Runs the AI operations that need ToolJet’s Python service.'],
];

/** The outbound HTTPS domains to allow, each with what it's for, and all of them to copy. */
export function AiDomains() {
  return (
    <div className="ai-domains">
      <ul className="ai-domains__list">
        {DOMAINS.map(([host, why]) => (
          <li key={host}><code>https://{host}</code><span>{why}</span><em>443</em></li>
        ))}
      </ul>
      <Output label="Allow outbound HTTPS (443) to" text={DOMAINS.map(([h]) => h).join('\n')} lang="text" />
    </div>
  );
}
