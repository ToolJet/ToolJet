import React from 'react';
import Head from '@docusaurus/Head';
import Demo from '../Quickstart/Demo';
import { BuildScreen, GroupsScreen, QueryScreen, ReleaseScreen, WorkflowScreen } from './screens';

/*
 * The five scenes: product screens played by the Quickstart's Demo, with the
 * same cursor, camera and loop; here they also pause on hover. See Demo.jsx for what a step can do.
 * One fictional support desk runs through every scene.
 */

// The React Builder app is set in Geist, as on the Quickstart page.
const FONTS = 'https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono&family=Inter:wght@400;500;600&display=swap';

/* ---------- 1. Build ---------- */
const BUILD = [
  { say: 'Visual Builder: drag components from the components panel onto the canvas.', set: { builder: 'visual', panel: true }, phone: { x: 0, y: 0, w: 700 }, hold: 1400 },
  { click: 'part-button', drag: { to: 'drop', label: 'Button' }, set: { panel: false, picked: 'button', button: 'New ticket' }, phone: { x: 520, y: 0, w: 760 }, hold: 2600 },
  { say: 'React Builder: an application written in React and TypeScript, with its code right beside it.', set: { builder: 'react' }, phone: { x: 0, y: 0, w: 760 }, hold: 1000 },
  { click: 'code-button', set: { code: true }, phone: { x: 720, y: 48, w: 560 }, hold: 3200 },
];

export function BuildScene() {
  return (
    <>
      <Head><link rel="stylesheet" href={FONTS} /></Head>
      <Demo pauseOnHover label="Building in Visual Builder and in React Builder" steps={BUILD} screen={BuildScreen} />
    </>
  );
}

/* ---------- 2. Connect data ---------- */
const DATA = [
  { say: 'A query reads the open tickets from PostgreSQL with SQL.', set: { query: 0 }, phone: { x: 840, y: 48, w: 440 }, hold: 2000 },
  { say: 'A REST API query sets the method, the URL and its parameters.', click: 'query-1', set: { query: 1 }, hold: 2400 },
  { say: 'A Google Sheets query reads a range of cells from a sheet.', click: 'query-2', set: { query: 2 }, hold: 2400 },
  { say: 'A ToolJet Database query picks a table and filters it, with no SQL to write.', click: 'query-3', set: { query: 3 }, hold: 2800 },
];

export const DataScene = () => <Demo pauseOnHover label="Queries on four different data sources" steps={DATA} screen={QueryScreen} />;

/* ---------- 3. Automate ---------- */
const FLOW = [
  { say: 'A workflow can start from an application, a webhook or a schedule. This one runs every hour, and you can also run it yourself.', set: { stage: 0 }, phone: { x: 0, y: 0, w: 760 }, hold: 1800 },
  { say: 'Select Run, and the run begins at the Start node.', click: 'run', set: { stage: 1 }, hold: 1000 },
  { say: 'A ToolJet Database node fetches the tickets that are overdue.', set: { stage: 2 }, hold: 1300 },
  { say: 'An If node checks their priority. High-priority tickets take the true branch.', set: { stage: 3 }, hold: 1500 },
  { say: 'An AI agent node drafts a reply to each ticket.', set: { stage: 4 }, hold: 1500 },
  { say: 'A Slack node lets the team know.', set: { stage: 5 }, hold: 1300 },
  { say: 'The run is complete, and every step is recorded in the logs.', set: { stage: 6 }, hold: 3400 },
];

export const AutomateScene = () => <Demo pauseOnHover label="Running a workflow, node by node" steps={FLOW} screen={WorkflowScreen} />;

/* ---------- 4. Release ---------- */
const VERSIONS = { x: 560, y: 0, w: 720 };
const RELEASE = [
  { say: 'Every version starts in Development, where your team builds and tests it.', view: VERSIONS, phone: { x: 790, y: 0, w: 490 }, hold: 1300 },
  { click: 'version', set: { menu: true }, hold: 1000 },
  { say: 'Promote it to Staging for testing.', click: 'action', set: { env: 1 }, hold: 1400 },
  { say: 'Promote it to Production.', click: 'action', set: { env: 2 }, hold: 1400 },
  { say: 'Release it, and your users see the new version.', click: 'action', set: { released: true }, hold: 3200 },
];

export const ReleaseScene = () => <Demo pauseOnHover label="Promoting a version and releasing it" steps={RELEASE} screen={ReleaseScreen} />;

/* ---------- 5. Control access ---------- */
const ACCESS = [
  { say: 'Admins have every permission in the workspace.', set: { role: 'admin' }, phone: { x: 412, y: 60, w: 700 }, hold: 1800 },
  { say: 'Builders build applications, and you decide what they can create and delete.', click: 'role-builder', set: { role: 'builder' }, hold: 1400 },
  { click: 'perm-apps-delete', set: { off: ['apps-delete'] }, hold: 1800 },
  { say: 'End users use the released applications they are given access to.', click: 'role-enduser', set: { role: 'enduser' }, hold: 3200 },
];

export const AccessScene = () => <Demo pauseOnHover label="Default permissions of each role, in workspace settings" steps={ACCESS} screen={GroupsScreen} />;
