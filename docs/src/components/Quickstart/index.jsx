import React, { useState } from 'react';
import Head from '@docusaurus/Head';
import Demo from './Demo';
import ClaudeCode from './ui/ClaudeCode';
import Editor from './ui/Editor';
import Home from './ui/Home';
import InboxApp from './ui/InboxApp';
import Suite from './ui/Suite';
import SupportApp from './ui/SupportApp';
import VisualEditor from './ui/VisualEditor';
import VsCode from './ui/VsCode';
import { CALLS } from './data';
import './ui/tooljet.css';
import './ui/claude-code.css';
import './ui/app.css';
import './ui/windows.css';
import './quickstart.css';

export { BuilderSwitch, For } from './Builder';

const FONTS = 'https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono&family=IBM+Plex+Sans:wght@400;500;600&family=Inter:wght@400;500;600&display=swap';

/**
 * The finished app, for readers to try, with what it is built with beside it:
 * the code in VS Code, or ToolJet's components. The window in use comes to the front.
 */
export function AppPreview({ visual }) {
  const [front, setFront] = useState(false);
  return (
    <div className={`qs-preview tj-ui${visual ? ' qs-preview--visual' : ''}`} data-front={front || undefined}>
      <Head><link rel="stylesheet" href={FONTS} /></Head>
      <div className="qs-preview__app" onPointerDown={() => setFront(true)} onFocus={() => setFront(true)}>{visual ? <InboxApp /> : <SupportApp />}</div>
      <div className="qs-preview__side" onPointerDown={() => setFront(false)}>{visual ? <Suite /> : <VsCode />}</div>
    </div>
  );
}

/* The steps of each demo. See Demo.jsx for what a step can do. */

const BUILD = [
  { say: 'Start a session in the coding agent.', hold: 800 },
  { say: 'Enter a description of the application.', set: { typed: true }, view: { x: 338, y: 110, w: 840 }, hold: 2500 },
  { say: 'ToolJet MCP creates the data, queries and screens.', click: 'send', set: { sent: true, calls: 1 }, view: { x: 318, y: 42, w: 880 }, hold: 800 },
  ...CALLS.slice(1).map((_, i) => ({ set: { calls: i + 2 }, hold: 620 })),
  { say: 'The application is ready. Select the link to open it.', set: { done: true } },
];

const OPEN = [
  { say: 'The application opens in React Builder.', set: { loading: true }, phone: { x: 0, y: 0, w: 760 }, hold: 1200 },
  { set: { loading: false }, hold: 1300 },
  { say: 'The application runs on the canvas. Select a ticket to view it.', click: 'ticket-1', set: { open: 1 }, phone: { x: 640, y: 40, w: 640 } },
];

const REFINE = [
  { say: 'Open the Code panel.', phone: { x: 0, y: 0, w: 760 }, hold: 900 },
  { click: 'code-button', set: { code: true }, hold: 900 },
  { say: 'Add the priority column.', view: { x: 600, y: 40, w: 680 }, phone: { x: 780, y: 40, w: 500 }, hold: 900 },
  { click: 'line', set: { edited: true }, hold: 1200 },
  { say: 'Save the file to update the application.', hold: 300 },
  { click: 'save', set: { saved: true }, hold: 500 },
  { view: { x: 0, y: 0, w: 1280 }, phone: { x: 54, y: 40, w: 680 } },
];

const RELEASE = [
  { say: 'Open the version menu.', set: { saved: true }, view: { x: 560, y: 0, w: 720 }, phone: { x: 660, y: 0, w: 480 }, hold: 900 },
  { click: 'version', set: { menu: true }, hold: 900 },
  { say: 'Promote the version to Staging.', click: 'action', set: { env: 1 }, hold: 1100 },
  { say: 'Promote the version to Production.', click: 'action', set: { env: 2 }, hold: 1100 },
  { say: 'Release the version.', click: 'action', set: { released: true }, hold: 1300 },
  { say: 'Select Share to view the application link.', set: { menu: false }, phone: { x: 800, y: 0, w: 480 }, hold: 700 },
  { click: 'share', set: { share: true }, view: { x: 240, y: 142, w: 800 }, phone: { x: 290, y: 30, w: 700 } },
];

/* Visual Builder */
const PROMPT_BOX = { x: 280, y: 130, w: 768 };
const BUILD_VISUAL = [
  { say: 'Open the Home page.', phone: { x: 330, y: 60, w: 670 }, hold: 900 },
  { say: 'Enter a description of the application.', click: 'prompt', set: { typed: true }, view: PROMPT_BOX, hold: 2500 },
  { say: 'Select Visual builder as the build mode.', click: 'mode', set: { choosing: true }, hold: 900 },
  { click: 'mode-visual', set: { choosing: false, mode: 'visual' }, hold: 800 },
  { say: 'Submit the prompt to start the build.', click: 'send', set: { sent: true }, view: { x: 0, y: 0, w: 1280 }, phone: { x: 0, y: 0, w: 620 } },
];

const OPEN_VISUAL = [
  { say: 'Data: ToolJet AI reads the table structure.', set: { chat: 'data', built: 0 }, phone: { x: 0, y: 0, w: 620 }, hold: 1500 },
  { say: 'Build: components appear on the canvas as they are added.', set: { chat: 'build', built: 1 }, hold: 1200 },
  { set: { built: 2 }, phone: { x: 454, y: 0, w: 826 }, hold: 1300 },
  { set: { built: 3 }, hold: 1500 },
  { say: 'Check: ToolJet AI verifies the application.', set: { chat: 'check' }, phone: { x: 0, y: 0, w: 620 }, hold: 1500 },
  { say: 'The build is complete.', set: { chat: 'done' }, phone: { x: 454, y: 0, w: 826 } },
];

const REFINE_VISUAL = [
  { say: 'Open the components panel.', phone: { x: 0, y: 0, w: 700 }, hold: 900 },
  { click: 'add', set: { panel: true }, hold: 900 },
  { say: 'Drag a Button component onto the canvas.', hold: 300 },
  { phone: { x: 520, y: 0, w: 760 }, click: 'part-button', drag: { to: 'drop', label: 'Button' }, set: { button: 'Button', panel: false, picked: 'button' }, hold: 1300 },
  { say: 'Set the button label in the properties panel.', view: { x: 560, y: 0, w: 720 }, hold: 900 },
  { click: 'label', set: { button: 'New ticket' } },
];

// The version menu sits further right here: there is no security result beside it.
const RELEASE_VISUAL = RELEASE.map((s) => ({
  ...s,
  set: { ...s.set, ...(s === RELEASE[0] && { button: 'New ticket' }) },
  phone: s === RELEASE[0] ? { x: 790, y: 0, w: 490 } : (s.set?.share && s.phone) || undefined,
}));

export const BuildDemo = ({ builder }) => (builder === 'visual'
  ? <Demo label="Asking ToolJet AI for the app" steps={BUILD_VISUAL} screen={Home} />
  : <Demo label="Building the app from a coding agent" steps={BUILD} screen={ClaudeCode} screenProps={{ href: '#review' }} phoneSize={{ w: 460, h: 700 }} live />);
export const OpenDemo = ({ builder }) => (builder === 'visual'
  ? <Demo label="ToolJet AI building the app in Visual Builder" steps={OPEN_VISUAL} screen={VisualEditor} />
  : <Demo label="Opening the app in React Builder" steps={OPEN} screen={Editor} />);
export const RefineDemo = ({ builder }) => (builder === 'visual'
  ? <Demo label="Adding a button on the canvas" steps={REFINE_VISUAL} screen={VisualEditor} />
  : <Demo label="Adding a column in the code" steps={REFINE} screen={Editor} />);
export const ReleaseDemo = ({ builder }) => (builder === 'visual'
  ? <Demo label="Releasing and sharing the app" steps={RELEASE_VISUAL} screen={VisualEditor} />
  : <Demo label="Releasing and sharing the app" steps={RELEASE} screen={Editor} />);
