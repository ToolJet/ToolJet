import React from 'react';
import { useReducedMotion, useInView } from 'motion/react';
import { useHistory } from '@docusaurus/router';
import useBrokenLinks from '@docusaurus/useBrokenLinks';
import useBaseUrl, { useBaseUrlUtils } from '@docusaurus/useBaseUrl';
import {
    LayoutGrid, Code2, Sparkles, Play, Cpu, Target, ArrowUp, ArrowRight, Cloud, Container, Server,
    Ship, Boxes, Hexagon, Layers, FileText, Folder, Wand2, KeyRound, Lock, Users, ScrollText,
    Palette, Gem, Mail, GitBranch, CircleDot, ShoppingBag, Flag, ShieldCheck, MessageCircle,
    Zap, Database,
} from 'lucide-react';
import { useVersionedHref } from '@site/src/components/DocBlocks';
import {
    m, Reveal, Stagger, StaggerItem, useSpotlight, fadeUp, fadeIn, slideIn, drawX, spring,
} from '@site/src/components/Motion';
import './DocsHome.css';

/* ------------------------------------------------------------------ */
/* Content                                                             */
/* ------------------------------------------------------------------ */

const setupLinks = [
    { icon: Play, title: 'Try ToolJet', text: 'Run ToolJet with Docker in under 2 minutes.', href: '/docs/setup/try-tooljet/' },
    { icon: Cpu, title: 'System Requirements', text: 'Hardware and software you need for good performance.', href: '/docs/setup/system-requirements/' },
    { icon: Target, title: 'Choose Your ToolJet', text: 'LTS or pre-release: pick the version that fits.', href: '/docs/setup/choose-your-tooljet/' },
    { icon: ArrowUp, title: 'Upgrade to LTS', text: 'Move to Long Term Support for stability and critical updates.', href: '/docs/setup/upgrade-to-lts/' },
];

const deployOptions = [
    { icon: Cloud, title: 'DigitalOcean', href: '/docs/setup/digitalocean/' },
    { icon: Container, title: 'Docker', href: '/docs/setup/docker/' },
    { icon: Server, title: 'AWS AMI', href: '/docs/setup/ami/' },
    { icon: Server, title: 'AWS ECS', href: '/docs/setup/ecs/' },
    { icon: Server, title: 'OpenShift', href: '/docs/setup/openshift/' },
    { icon: Ship, title: 'Helm', href: '/docs/setup/helm/' },
    { icon: Hexagon, title: 'Kubernetes', href: '/docs/setup/kubernetes/' },
    { icon: Hexagon, title: 'Kubernetes (GKE)', href: '/docs/setup/kubernetes-gke/' },
    { icon: Hexagon, title: 'Kubernetes (AKS)', href: '/docs/setup/kubernetes-aks/' },
    { icon: Hexagon, title: 'Kubernetes (EKS)', href: '/docs/setup/kubernetes-eks/' },
    { icon: Cloud, title: 'Azure Container Apps', href: '/docs/setup/azure-container/' },
    { icon: Cloud, title: 'Google Cloud Run', href: '/docs/setup/google-cloud-run/' },
];

const dataLinks = [
    { icon: Layers, title: 'Overview', text: 'How connecting data sources to ToolJet works.', href: '/docs/data-sources/overview/' },
    { icon: FileText, title: 'Sample Data Source', text: 'Try features and workflows with ready-made data.', href: '/docs/data-sources/sample-data-sources/' },
    { icon: Folder, title: 'Data Source Library', text: 'Connect databases, APIs and other services.', href: '/docs/data-sources/overview/' },
    { icon: Wand2, title: 'Transformation', text: 'Reshape and format data from any source.', href: '/docs/app-builder/connecting-with-data-sources/transforming-data/' },
];

// Positions are percentages of the hub's drawing area; the centre is 50/50.
// Data sources around the hub: an inner ring wired to ToolJet and a
// fainter outer ring. Positions are % of the drawing area (centre 50/50).
const pluginIcon = (id) => `/img/marketplace/plugins/${id}/icon.svg`;
const ring = (items, rx, ry, offset = 0) => items.map((n, i) => {
    const a = (i / items.length) * Math.PI * 2 + offset;
    return { ...n, x: +(50 + rx * Math.cos(a)).toFixed(2), y: +(50 + ry * Math.sin(a)).toFixed(2) };
});
const innerNodes = ring([
    { name: 'PostgreSQL', src: '/img/setup/icons/postgresql.svg' },
    { name: 'Salesforce', src: pluginIcon('salesforce') },
    { name: 'Snowflake', abbr: 'Sf', color: '#29b5e8' },
    { name: 'OpenAI', src: pluginIcon('openai') },
    { name: 'MySQL', abbr: 'My', color: '#00758f' },
    { name: 'Slack', src: '/img/slack-icon.svg' },
    { name: 'MongoDB', abbr: 'Mg', color: '#13aa52' },
    { name: 'HubSpot', src: pluginIcon('hubspot') },
], 27, 31, -Math.PI / 2);
const outerNodes = ring([
    { name: 'Supabase', src: pluginIcon('supabase') },
    { name: 'Redshift', src: pluginIcon('redshift') },
    { name: 'Jira', src: pluginIcon('jira') },
    { name: 'GitHub', src: pluginIcon('github') },
    { name: 'Amazon S3', abbr: 'S3', color: '#e25444' },
    { name: 'Gmail', src: pluginIcon('gmail') },
    { name: 'Stripe', abbr: 'St', color: '#635bff' },
    { name: 'Anthropic', src: pluginIcon('anthropic') },
    { name: 'Cloud Spanner', src: pluginIcon('spanner') },
    { name: 'Google Sheets', abbr: 'Gs', color: '#0f9d58' },
    { name: 'ServiceNow', src: pluginIcon('servicenow') },
    { name: 'REST API', abbr: '{}', color: '#6b7280' },
    { name: 'Couchbase', src: pluginIcon('couchbase') },
    { name: 'SharePoint', src: pluginIcon('sharepoint') },
], 44, 42, -Math.PI / 2 + Math.PI / 14);

const orgLinks = [
    { icon: LayoutGrid, title: 'Workspaces', href: '/docs/tj-setup/workspaces/' },
    { icon: KeyRound, title: 'User authentication', href: '/docs/user-management/authentication/self-hosted/overview/' },
    { icon: Lock, title: 'Permissions', href: '/docs/user-management/role-based-access/access-control/' },
    { icon: Users, title: 'Users and groups', href: '/docs/user-management/role-based-access/user-roles/' },
    { icon: ScrollText, title: 'Audit logs', href: '/docs/security/audit-logs/' },
    { icon: Palette, title: 'White label', href: '/docs/tj-setup/org-branding/white-labeling/' },
    { icon: Gem, title: 'Super admin', href: '/docs/user-management/role-based-access/super-admin/' },
    { icon: Mail, title: 'Licensing', href: '/docs/tj-setup/licensing/self-hosted/' },
];

const releaseLinks = [
    { icon: GitBranch, title: 'Git Sync', text: 'Sync apps with a Git repository for version control and teamwork.', href: '/docs/development-lifecycle/gitsync/overview/' },
    { icon: Layers, title: 'Multi-Environment', text: 'Move apps from development to staging to production.', href: '/docs/development-lifecycle/environment/self-hosted/multi-environment/' },
    { icon: CircleDot, title: 'Versioning and Release', text: 'Track changes, roll back and keep releases stable.', href: '/docs/development-lifecycle/release/version-control/' },
];

const resourceLinks = [
    { icon: ShoppingBag, title: 'Marketplace', text: 'Plugins and integrations that extend ToolJet.', href: '/docs/marketplace/marketplace-overview/', glow: 'b' },
    { icon: Flag, title: 'Tracking', text: 'What ToolJet tracks anonymously, and how to turn it off.', href: '/docs/tracking/', glow: 'a' },
    { icon: ShieldCheck, title: 'Security', text: 'SOC 2, encryption and how credentials are handled.', href: '/docs/security/compliance/', glow: 'b' },
];

/* ------------------------------------------------------------------ */
/* Building blocks                                                     */
/* ------------------------------------------------------------------ */

/**
 * A docs link that keeps readers inside the version they are on.
 *
 * Docusaurus's Link prefetches every linked page's code as soon as the
 * link scrolls into view, with its own IntersectionObserver per link,
 * re-created on every render. With 80-odd links on this page that is the
 * main thing that made scrolling stutter on slow devices. This link
 * navigates the same way (client-side, no reload) and still loads the
 * target's code ahead of the click, but only on hover, focus or touch.
 */
const VLink = React.forwardRef(function VLink(
    { to, onClick, onPointerEnter, onFocus, onTouchStart, ...props },
    ref,
) {
    const { withBaseUrl } = useBaseUrlUtils();
    const href = withBaseUrl(useVersionedHref(to));
    const history = useHistory();
    // Keeps these links in the build's broken-link check.
    useBrokenLinks().collectLink(href);
    const preloaded = React.useRef(false);
    const preload = () => {
        if (!preloaded.current && typeof window !== 'undefined' && window.docusaurus) {
            window.docusaurus.preload(href);
            preloaded.current = true;
        }
    };
    const withPreload = (handler) => (event) => {
        preload();
        if (handler) handler(event);
    };
    const handleClick = (event) => {
        if (onClick) onClick(event);
        const modified = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
        if (event.defaultPrevented || event.button !== 0 || modified || props.target) return;
        event.preventDefault();
        history.push(href);
    };
    return (
        <a
            ref={ref}
            href={href}
            onClick={handleClick}
            onPointerEnter={withPreload(onPointerEnter)}
            onFocus={withPreload(onFocus)}
            onTouchStart={withPreload(onTouchStart)}
            {...props}
        />
    );
});


// Hover lift and press live in CSS (.tj-lift, .tj-nudge): they use the
// `translate` and `scale` properties, so they run on the compositor and
// never fight the reveal animation, which owns `transform`.

function SectionHead({ eyebrow, title, lead, children }) {
    const head = (
        <Stagger className="tj-head" gap={0.07}>
            <StaggerItem as="span" className="tj-eyebrow">{eyebrow}</StaggerItem>
            <StaggerItem as="h2" className="tj-h2">{title}</StaggerItem>
            {lead && <StaggerItem as="p" className="tj-lead">{lead}</StaggerItem>}
        </Stagger>
    );
    return children
        ? <div className="tj-head-row">{head}<Reveal variants={fadeIn} delay={0.2}>{children}</Reveal></div>
        : head;
}

// A text card with a coloured accent, used for the build options and platform features.
function Feature({ href, icon: Icon, title, badge, accent, children }) {
    const spot = useSpotlight();
    return (
        <VLink
            to={href}
            className={`tj-card tj-feature tj-feature--plain tj-spot tj-lift ${fadeUp}`}
            style={accent ? { '--accent': accent } : undefined}
            onPointerMove={spot}
        >
            <div className="tj-feature__body">
                <div className="tj-feature__title">
                    {Icon && <span className="tj-icon"><Icon size={18} /></span>}
                    <h3>{title}</h3>
                    {badge && <span className="tj-pill">{badge}</span>}
                </div>
                <p>{children}</p>
                <span className="tj-feature__more" aria-hidden="true">Learn more <ArrowRight size={14} /></span>
            </div>
        </VLink>
    );
}

function Row({ icon: Icon, title, text, href, boxed = true, highlight }) {
    const { children: glide, ...handlers } = highlight || {};
    return (
        <VLink
            to={href}
            className={`tj-row ${boxed ? 'tj-card tj-nudge' : ''} ${fadeUp}`}
            {...handlers}
        >
            {glide}
            {boxed
                ? <span className="tj-icon tj-icon--sm"><Icon size={15} /></span>
                : <Icon size={18} />}
            <span className="tj-row__text">
                <strong>{title}</strong>
                <span>{text}</span>
            </span>
            <ArrowRight size={16} className="tj-row__arrow" aria-hidden="true" />
        </VLink>
    );
}

/**
 * A highlight that glides between hovered items using a shared layoutId,
 * the way macOS menus track the pointer.
 */
function useGlide() {
    const id = React.useId();
    const [active, setActive] = React.useState(null);
    const bind = (key) => ({
        // Pointer events: Docusaurus Link replaces onMouseEnter with its prefetch handler.
        onPointerEnter: () => setActive(key),
        onFocus: () => setActive(key),
        onBlur: () => setActive(null),
        children: active === key
            ? <m.span layoutId={`glide-${id}`} className="tj-glide" transition={spring.glide} aria-hidden="true" />
            : null,
    });
    const container = { onPointerLeave: () => setActive(null) };
    return [bind, container];
}

function Chips({ items, iconBoxed }) {
    const [bind, container] = useGlide();
    return (
        <Stagger className="tj-chips" gap={0.03} {...container}>
            {items.map(({ icon: Icon, title, href }) => {
                const { children: glide, ...handlers } = bind(title);
                return (
                    <VLink key={title} to={href} title={title} className={`tj-chip tj-press ${fadeUp}`} {...handlers}>
                        {glide}
                        {iconBoxed
                            ? <span className="tj-chip__icon"><Icon size={13} strokeWidth={2.2} /></span>
                            : <Icon size={16} aria-hidden="true" />}
                        <span>{title}</span>
                    </VLink>
                );
            })}
        </Stagger>
    );
}

const popIn = fadeIn;

function NodeIcon({ src, abbr, color }) {
    const url = useBaseUrl(src || '/');
    return src ? <img src={url} alt="" width="18" height="18" /> : <b style={{ background: color }}>{abbr}</b>;
}

function DataHub({ logo }) {
    return (
        <Reveal aria-hidden="true" className="tj-hub tj-ring" variants={fadeUp}>
            <div className="tj-hub__bar tj-hub__bar--top">
                <strong>Data sources</strong>
                <span className="tj-hub__live"><i />Connected to 100+ data sources</span>
                <span className="tj-hub__add">+ Add data source</span>
            </div>
            <Stagger className="tj-hub__area" gap={0.03} delay={0.2}>
                <svg className={`tj-hub__lines ${fadeIn}`} viewBox="0 0 100 100" preserveAspectRatio="none">
                    {innerNodes.map((n) => (
                        <line key={n.name} x1="50" y1="50" x2={n.x} y2={n.y} vectorEffect="non-scaling-stroke" />
                    ))}
                </svg>
                {innerNodes.filter((_, i) => i % 2 === 0).map((n, i) => (
                    <span
                        key={n.name}
                        className={`tj-hub__pulse ${i % 2 ? 'tj-hub__pulse--v' : ''}`}
                        style={{ left: `${(50 + n.x) / 2}%`, top: `${(50 + n.y) / 2}%`, animationDelay: `${i * 0.5}s` }}
                    />
                ))}
                {[...outerNodes, ...innerNodes].map((n) => (
                    <span
                        key={n.name}
                        title={n.name}
                        className={`tj-hub__node ${outerNodes.includes(n) ? 'tj-hub__node--outer' : ''} ${popIn}`}
                        style={{ left: `${n.x}%`, top: `${n.y}%` }}
                    >
                        <NodeIcon {...n} />
                    </span>
                ))}
                <div className={`tj-hub__center ${popIn}`}>
                    <span className="tj-hub__brand">
                        <img src={logo} alt="" />
                        <span><strong>ToolJet</strong><em>Connected to 100+ data sources</em></span>
                    </span>
                    <span className="tj-hub__query"><i />getOrders · 128 rows · 42 ms</span>
                </div>
            </Stagger>
            <div className="tj-hub__bar tj-hub__bar--bottom">
                <span>Databases</span><span>APIs</span><span>SaaS</span><span>Storage</span>
                <span className="tj-hub__count">100+ data sources</span>
            </div>
        </Reveal>
    );
}

// Data sources shown in the logo marquee. Plugins with an icon in
// static/img use it; built-in sources without one get a monogram tile.
const plugin = (id) => `/img/marketplace/plugins/${id}/icon.svg`;
const logoRows = [
    [
        { name: 'PostgreSQL', src: '/img/setup/icons/postgresql.svg' },
        { name: 'MySQL', abbr: 'My', color: '#00758f' },
        { name: 'MongoDB', abbr: 'Mg', color: '#13aa52' },
        { name: 'Snowflake', abbr: 'Sf', color: '#29b5e8' },
        { name: 'Redshift', src: plugin('redshift') },
        { name: 'BigQuery', abbr: 'BQ', color: '#4285f4' },
        { name: 'Cloud Spanner', src: plugin('spanner') },
        { name: 'MS SQL Server', abbr: 'SQ', color: '#cc2927' },
        { name: 'Supabase', src: plugin('supabase') },
        { name: 'Couchbase', src: plugin('couchbase') },
        { name: 'Redis', abbr: 'Rd', color: '#d82c20' },
        { name: 'Elasticsearch', abbr: 'Es', color: '#00a9a5' },
        { name: 'PrestoDB', src: plugin('prestodb') },
        { name: 'HarperDB', src: plugin('harperdb') },
        { name: 'PocketBase', src: plugin('pocketbase') },
        { name: 'Prometheus', src: plugin('prometheus') },
        { name: 'Pinecone', src: plugin('pinecone') },
        { name: 'Qdrant', src: plugin('qdrant') },
        { name: 'Weaviate', src: plugin('weaviate') },
        { name: 'Amazon S3', abbr: 'S3', color: '#e25444' },
        { name: 'Google Sheets', abbr: 'Gs', color: '#0f9d58' },
        { name: 'Airtable', abbr: 'At', color: '#f82b60' },
        { name: 'REST API', abbr: '{}', color: '#6b7280' },
        { name: 'GraphQL', abbr: 'GQ', color: '#e535ab' },
    ],
    [
        { name: 'Salesforce', src: plugin('salesforce') },
        { name: 'HubSpot', src: plugin('hubspot') },
        { name: 'Jira', src: plugin('jira') },
        { name: 'GitHub', src: plugin('github') },
        { name: 'Slack', src: '/img/slack-icon.svg' },
        { name: 'Gmail', src: plugin('gmail') },
        { name: 'Google Calendar', src: plugin('googlecal') },
        { name: 'SharePoint', src: plugin('sharepoint') },
        { name: 'Microsoft Graph', src: plugin('microsoft-graph') },
        { name: 'ServiceNow', src: plugin('servicenow') },
        { name: 'Asana', src: plugin('asana') },
        { name: 'ClickUp', src: plugin('clickup') },
        { name: 'Intercom', src: plugin('intercom') },
        { name: 'QuickBooks', src: plugin('quickbooks') },
        { name: 'Xero', src: plugin('xero') },
        { name: 'Stripe', abbr: 'St', color: '#635bff' },
        { name: 'Twilio', abbr: 'Tw', color: '#f22f46' },
        { name: 'OpenAI', src: plugin('openai') },
        { name: 'Anthropic', src: plugin('anthropic') },
        { name: 'Gemini', src: plugin('gemini') },
        { name: 'Mistral', src: plugin('mistral') },
        { name: 'Cohere', src: plugin('cohere') },
        { name: 'Hugging Face', src: plugin('huggingface') },
        { name: 'Amazon Bedrock', src: plugin('bedrock') },
        { name: 'AWS Lambda', src: plugin('lambda') },
        { name: 'Amazon Textract', src: plugin('textract') },
        { name: 'UPS', src: plugin('ups') },
        { name: 'FedEx', src: plugin('fedex') },
    ],
];

function LogoChip({ name, src, abbr, color }) {
    const url = useBaseUrl(src || '/');
    return (
        <span className="tj-logo">
            {src
                ? <img src={url} alt="" loading="lazy" width="22" height="22" />
                : <b style={{ background: color }}>{abbr}</b>}
            {name}
        </span>
    );
}

/**
 * Two rows of data source logos drifting in opposite directions.
 * Each row is rendered twice so the loop is seamless; hovering pauses it,
 * and it stays still for readers who prefer reduced motion.
 */
function LogoMarquee() {
    return (
        <Reveal className="tj-marquee" variants={fadeIn}>
            <span className="tj-sr">Supported data sources include: {logoRows.flat().map((l) => l.name).join(', ')}.</span>
            {logoRows.map((row, i) => (
                <div key={i} aria-hidden="true" className={`tj-marquee__row ${i % 2 ? 'tj-marquee__row--rev' : ''}`}>
                    <div className="tj-marquee__track">
                        {[...row, ...row].map((l, j) => <LogoChip key={`${l.name}-${j}`} {...l} />)}
                    </div>
                </div>
            ))}
        </Reveal>
    );
}

// The self-hosted console: the install command, then ToolJet's services
// running on the reader's own machine, with live request logs.
const termLines = [
    [<span key="p" className="tj-term__p">$</span>, ' docker run --name tooljet --restart unless-stopped \\'],
    ['    -p 80:80 --platform linux/amd64 \\'],
    ['    -v tooljet_data:/var/lib/postgresql/16/main \\'],
    ['    tooljet/try:ee-lts-latest'],
    [<span key="o" className="tj-term__ok">✓ ToolJet is running at http://localhost:80</span>],
];
const termLine = slideIn;
const services = [
    { name: 'tooljet-server', host: 'localhost:80', state: 'Running' },
    { name: 'postgresql', host: 'localhost:5432', state: 'Healthy' },
    { name: 'redis', host: 'localhost:6379', state: 'Healthy' },
];
const requestLog = [
    ['GET', '/api/apps', '200', '18 ms'],
    ['POST', '/api/data-queries/run', '200', '42 ms'],
    ['GET', '/api/workspaces/current', '200', '9 ms'],
    ['POST', '/api/workflows/execute', '201', '120 ms'],
    ['GET', '/api/data-sources', '200', '14 ms'],
    ['POST', '/api/auth/sso/okta', '302', '31 ms'],
    ['GET', '/api/apps/orders/versions', '200', '11 ms'],
];

// Streams request log lines while the console is on screen.
function useLiveLog(ref, size = 4) {
    const reduce = useReducedMotion();
    const inView = useInView(ref, { margin: '-10% 0px' });
    const [tick, setTick] = React.useState(size);
    React.useEffect(() => {
        if (reduce || !inView) return undefined;
        const id = setInterval(() => setTick((t) => t + 1), 1600);
        return () => clearInterval(id);
    }, [reduce, inView]);
    return Array.from({ length: size }, (_, i) => {
        const n = tick - size + i;
        return { key: n, line: requestLog[((n % requestLog.length) + requestLog.length) % requestLog.length] };
    });
}

function Terminal() {
    const ref = React.useRef(null);
    const log = useLiveLog(ref);
    return (
        <Reveal className="tj-term tj-ring" variants={fadeUp}>
            <div className="tj-term__bar">
                <i /><i /><i /><span>Terminal · ops@localhost</span>
                <span className="tj-term__live"><b />Live</span>
            </div>
            <Stagger as="pre" gap={0.18} delay={0.3}>
                {termLines.map((parts, i) => (
                    <span key={i} className={`tj-term__line ${termLine}`}>{parts}</span>
                ))}
            </Stagger>
            <div ref={ref} className="tj-term__panel">
                <div className="tj-term__head"><span>Service</span><span>Host</span><span>Status</span></div>
                {services.map((sv) => (
                    <div key={sv.name} className="tj-term__svc">
                        <span>{sv.name}</span>
                        <span className="tj-term__host">{sv.host}</span>
                        <span className="tj-term__state"><b />{sv.state}</span>
                    </div>
                ))}
            </div>
            <div className="tj-term__log" aria-hidden="true">
                {/* Each tick remounts the rows, and a CSS animation slides them up by
                    one row: a single compositor transform, no layout measuring. */}
                <div key={log[log.length - 1].key} className="tj-term__rows">
                    {log.map(({ key, line: [method, path, code, ms] }) => (
                        <div key={key} className="tj-term__req">
                            <span className="tj-term__method">{method}</span>
                            <span className="tj-term__path">{path}</span>
                            <span className="tj-term__code">{code}</span>
                            <span className="tj-term__ms">{ms}</span>
                        </div>
                    ))}
                </div>
            </div>
            <div className="tj-term__foot">
                <ShieldCheck size={13} strokeWidth={2.2} aria-hidden="true" />
                Self-hosted on your own infrastructure, behind your firewall.
            </div>
        </Reveal>
    );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

// The three ways to build, shown as glass cards on the hero.
const buildOptions = [
    {
        icon: LayoutGrid,
        title: 'Visual Builder',
        text: 'Drag components onto a canvas and wire them to data.',
        href: '/docs/app-builder/visual-builder/overview/',
        tone: 'blue',
    },
    {
        icon: Code2,
        title: 'React Builder',
        text: 'Write React and TypeScript with sign-in, data and releases built in.',
        href: '/docs/app-builder/react-builder/overview/',
        tone: 'violet',
        badge: 'New',
    },
    {
        icon: Sparkles,
        title: 'ToolJet AI and coding agents',
        text: 'Describe the app, or build from Claude Code, Codex or any MCP agent.',
        href: '/docs/build-with-ai/overview/',
        tone: 'pink',
    },
];

function GlassCard({ icon: Icon, title, text, href, tone, badge, index }) {
    const spot = useSpotlight();
    return (
        <VLink
            to={href}
            className={`tj-glass tj-spot tj-glass--${tone} tj-enter tj-lift`}
            style={{ '--i': 3 + index }}
            onPointerMove={spot}
        >
            <span className="tj-glass__icon"><Icon size={20} strokeWidth={2} /></span>
            <span className="tj-glass__text">
                <strong>{title}{badge && <em>{badge}</em>}</strong>
                <span>{text}</span>
            </span>
            <ArrowRight size={18} className="tj-glass__arrow" aria-hidden="true" />
        </VLink>
    );
}

function Hero() {
    const { withBaseUrl } = useBaseUrlUtils();
    const product = withBaseUrl('/img/home/hero-product.jpg');
    const productAt = (w) => `${withBaseUrl(`/img/home/hero-product-${w}.jpg`)} ${w}w`;
    // Phones get an 800px image instead of decoding the full 2000px one.
    const productSet = [productAt(800), productAt(1200), productAt(1600), `${product} 2000w`].join(', ');

    return (
        <section className="tj-hero">
            <div className="tj-stage">
                <div aria-hidden="true" className="tj-aurora">
                    <i className="tj-aurora__a" />
                    <i className="tj-aurora__b" />
                    <i className="tj-aurora__c" />
                </div>
                <div aria-hidden="true" className="tj-stage__grid" />

                {/* The entrance uses CSS keyframes so it doesn't wait for JavaScript (fast LCP). */}
                <div className="tj-hero__inner">
                    <VLink to="/docs/app-builder/react-builder/overview/" className="tj-announce tj-enter" style={{ '--i': 0 }}>
                        <span className="tj-announce__tag">New</span>
                        <span>React Builder<span className="tj-announce__more">: build ToolJet apps in code</span></span>
                        <ArrowRight size={14} aria-hidden="true" />
                    </VLink>
                    <h1 className="tj-h1 tj-enter" style={{ '--i': 1 }}>
                        ToolJet <span className="tj-grad">Documentation</span>
                    </h1>
                    <p className="tj-hero__sub tj-enter" style={{ '--i': 2 }}>
                        Build internal tools visually, in React, or with AI. One platform for data,
                        sign-in, permissions and releases.
                    </p>
                </div>

                <div className="tj-glass-row">
                    {buildOptions.map((o, i) => <GlassCard key={o.title} index={i} {...o} />)}
                </div>

                <div className="tj-window-wrap tj-enter" style={{ '--i': 6 }}>
                    <div className="tj-window">
                        <div className="tj-window__bar" aria-hidden="true">
                            <i /><i /><i />
                            <span>app.tooljet.com · Northwind Dispatch</span>
                        </div>
                        <img
                            src={product}
                            srcSet={productSet}
                            sizes="(max-width: 996px) calc(100vw - 28px), min(1072px, calc(100vw - 348px))"
                            width="2000"
                            height="1072"
                            alt="A ToolJet app, Northwind Dispatch, built with React Builder, next to its source code"
                            fetchpriority="high"
                            decoding="async"
                        />
                    </div>
                </div>
            </div>
        </section>
    );
}

/**
 * Pauses the looping decorations (aurora, hub pulses, logo marquee,
 * console) while they are off screen, so the page does no animation work
 * for things nobody can see.
 */
function usePauseOffscreen(rootRef) {
    React.useEffect(() => {
        const root = rootRef.current;
        if (!root || typeof IntersectionObserver === 'undefined') return undefined;
        const io = new IntersectionObserver(
            (entries) => entries.forEach((e) => e.target.toggleAttribute('data-offscreen', !e.isIntersecting)),
            { rootMargin: '120px 0px' },
        );
        root.querySelectorAll('.tj-stage, .tj-hub, .tj-marquee, .tj-term').forEach((el) => io.observe(el));
        return () => io.disconnect();
    }, [rootRef]);
}

export default function DocsHome() {
    const logo = useBaseUrl('/img/tooljet-ai-favicon.svg');
    const rootRef = React.useRef(null);
    usePauseOffscreen(rootRef);
    const [bindRelease, releaseContainer] = useGlide();
    const resSpot = useSpotlight();

    return (
        <main ref={rootRef} className="tj-home home-page">
            <Hero />

            <div className="tj-body">
                {/* PLATFORM */}
                <section className="tj-section">
                    <Stagger>
                        <VLink to="/docs/build-with-ai/overview/" className={`tj-card tj-start tj-nudge ${fadeUp}`}>
                            <span className="tj-start__text">
                                <span className="tj-eyebrow">Getting Started</span>
                                <strong>Create and publish an app within minutes</strong>
                            </span>
                            <Stagger as="span" aria-hidden="true" className="tj-steps" gap={0.18} delay={0.2}>
                                <span className={fadeUp}><span className="tj-steps__n" style={{ background: 'var(--btn)' }}>1</span>Connect data</span>
                                <span className={`tj-steps__line ${drawX}`} />
                                <span className={fadeUp}><span className="tj-steps__n" style={{ background: 'var(--violet)' }}>2</span>Build the UI</span>
                                <span className={`tj-steps__line ${drawX}`} />
                                <span className={fadeUp}><span className="tj-steps__n" style={{ background: 'var(--pink)' }}>3</span>Release</span>
                            </Stagger>
                            <span className="tj-cta">Start building <ArrowRight size={16} aria-hidden="true" /></span>
                        </VLink>
                    </Stagger>
                    <SectionHead
                        eyebrow="Platform"
                        title="Everything your apps run on."
                        lead="Components, a built-in database and workflows come with every app, however you build it."
                    />
                    <Stagger className="tj-grid3" gap={0.1}>
                        <Feature href="/docs/app-builder/building-ui/component-library/" icon={Boxes} accent="var(--btn)" title="Components">
                            Three component libraries, ToolJet UI 1.0, Rocket 2.0 and Ant Design, or build custom components.
                        </Feature>
                        <Feature href="/docs/tooljet-db/tooljet-database/" icon={Database} accent="var(--violet)" title="ToolJet Database">
                            A built-in PostgreSQL database with a simple table editor. Manage and edit your data right inside ToolJet.
                        </Feature>
                        <Feature href="/docs/workflows/overview/" icon={Zap} accent="var(--pink)" title="Workflows">
                            Automate processes with step-by-step workflows your apps can run.
                        </Feature>
                    </Stagger>
                </section>

                {/* SETUP */}
                <section className="tj-section">
                    <SectionHead eyebrow="Setup ToolJet" title="Run it anywhere, in minutes." lead="Learn about the different ways you can deploy ToolJet.">
                        <VLink to="/docs/setup/" className="tj-more">Explore more <ArrowRight size={14} aria-hidden="true" /></VLink>
                    </SectionHead>
                    <div className="tj-split">
                        <Terminal />
                        <Stagger className="tj-stack" gap={0.08} delay={0.15}>
                            {setupLinks.map((l) => <Row key={l.title} {...l} />)}
                        </Stagger>
                    </div>
                    <div className="tj-group">
                        <Reveal as="h3" className="tj-eyebrow" variants={fadeIn}>Deployment</Reveal>
                        <Chips items={deployOptions} iconBoxed />
                    </div>
                </section>

                {/* DATA */}
                <section className="tj-section">
                    <SectionHead
                        eyebrow="Data"
                        title="Connect 100+ data sources."
                        lead="Databases, APIs, SaaS tools, AI models and storage, all queried from one editor."
                    >
                        <VLink to="/docs/data-sources/overview/" className="tj-more">Browse all data sources <ArrowRight size={14} aria-hidden="true" /></VLink>
                    </SectionHead>
                    <LogoMarquee />
                    <div className="tj-split">
                        <DataHub logo={logo} />
                        <Stagger className="tj-tiles" gap={0.08} delay={0.1}>
                            {dataLinks.map(({ icon: Icon, title, text, href }) => (
                                <VLink key={title} to={href} className={`tj-card tj-tile tj-nudge ${fadeUp}`}>
                                    <span className="tj-icon" style={{ width: 30, height: 30 }}><Icon size={16} /></span>
                                    <strong>{title}</strong>
                                    <span>{text}</span>
                                </VLink>
                            ))}
                        </Stagger>
                    </div>
                </section>

                {/* ORGANIZATION + RELEASES */}
                <section className="tj-duo">
                    <div>
                        <SectionHead eyebrow="Organization" title="Manage your organization." lead="Secure your apps and manage user authentication." />
                        <Reveal aria-hidden="true" className="tj-perm tj-ring" variants={fadeUp}>
                            <div className="tj-perm__head">
                                <strong>Permissions · Finance team</strong>
                                <span><ShieldCheck size={12} strokeWidth={2.5} />SSO enforced</span>
                            </div>
                            <div className="tj-perm__tr tj-perm__tr--head"><span>Role</span><span>View</span><span>Edit</span><span>Release</span></div>
                            <Stagger gap={0.1} delay={0.3}>
                                {[['Admin', 3], ['Builder', 2], ['End user', 1]].map(([role, n]) => (
                                    <div key={role} className={`tj-perm__tr ${fadeUp}`}>
                                        <span>{role}</span>
                                        {[0, 1, 2].map((i) => (i < n
                                            ? <span key={i} className="tj-yes">✓</span>
                                            : <span key={i} className="tj-no">–</span>))}
                                    </div>
                                ))}
                            </Stagger>
                        </Reveal>
                        <Chips items={orgLinks} />
                    </div>

                    <div>
                        <SectionHead eyebrow="Releases" title="Manage releases." lead="Control the release cycle of your apps." />
                        <Reveal aria-hidden="true" className="tj-rel tj-ring" variants={fadeUp}>
                            <Stagger className="tj-rel__envs" gap={0.18} delay={0.3}>
                                <span className={`tj-rel__env ${fadeUp}`}><b style={{ background: 'var(--soft)', color: 'var(--soft-text)' }}>Development</b><span>v2.4</span></span>
                                <span className={`tj-rel__line ${drawX}`} />
                                <span className={`tj-rel__env ${fadeUp}`}><b style={{ background: 'var(--amber-bg)', color: 'var(--amber-text)' }}>Staging</b><span>v2.3</span></span>
                                <span className={`tj-rel__line ${drawX}`} />
                                <span className={`tj-rel__env ${fadeUp}`}><b style={{ background: 'var(--green-bg)', color: 'var(--green-text)' }}>Production</b><span>v2.2 · live</span></span>
                            </Stagger>
                            <div className="tj-rel__log">
                                <span><span className="tj-rel__ring" /><span className="tj-rel__sha">a3f9e1c</span>Add approval flow<span className="tj-rel__branch">main</span></span>
                                <span><span className="tj-rel__ring tj-rel__ring--off" /><span className="tj-rel__sha">7b20d4e</span>Update orders query<span className="tj-rel__branch">main</span></span>
                            </div>
                        </Reveal>
                        <Stagger className="tj-list" gap={0.08} {...releaseContainer}>
                            {releaseLinks.map((l) => <Row key={l.title} {...l} boxed={false} highlight={bindRelease(l.title)} />)}
                        </Stagger>
                    </div>
                </section>

                {/* RESOURCES + HELP */}
                <section className="tj-section tj-section--tight">
                    <SectionHead eyebrow="More" title="Additional resources" />
                    <Stagger className="tj-res" gap={0.08}>
                        {resourceLinks.map(({ icon: Icon, title, text, href }) => (
                            <VLink
                                key={title}
                                to={href}
                                className={`tj-card tj-res__card tj-spot tj-nudge ${fadeUp}`}
                                onPointerMove={resSpot}
                            >
                                <span className="tj-icon"><Icon size={18} /></span>
                                <span className="tj-res__text">
                                    <strong>{title}</strong>
                                    <span>{text}</span>
                                </span>
                                <ArrowRight size={16} className="tj-row__arrow" aria-hidden="true" />
                            </VLink>
                        ))}
                    </Stagger>
                    <Reveal as="aside" aria-label="Get help" className="tj-help">
                        <span><MessageCircle size={18} aria-hidden="true" />Need help?</span>
                        <a href="https://join.slack.com/t/tooljet/shared_invite/zt-2rk4w42t0-ZV_KJcWU9VL1BBEjnSHLCA">Ask in Slack</a>
                        <a href="https://github.com/ToolJet/ToolJet/issues">Report an issue on GitHub</a>
                        <a href="https://www.tooljet.com/contact">Talk to sales</a>
                    </Reveal>
                </section>
            </div>
        </main>
    );
}
