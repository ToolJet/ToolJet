// The deployment overview and the Deployment section's reference pages: drawn with the
// Platform Overview's map, tracker and link grids, and the Quickstart's ToolJet kit and Demo player.
import React from 'react';
import StageNav from '../PlatformOverview/StageNav';
import '../Quickstart/ui/tooljet.css';
import '../Quickstart/quickstart.css';
import '../PlatformOverview/platform.css';
import './deploy.css';
import './pages.css';

export { default as DeployMap } from './DeployMap';
export { default as Links } from '../PlatformOverview/Links';
export { Requirements, Platforms, AiSetups, UpgradeSteps } from './blocks';
export { TryScene, ConfigScene } from './scenes';
export { Sizer, Hosts } from './sizing';
export { TagAnatomy } from './versions';
export { TryCommand, TryParts } from './try';
export { ProxyFlow, ProxyBuilder, SubpathBuilder } from './network';
export { PlatformMap, SetupBuilder, HelmBuilder, Workers, Steps, PortRules } from './platforms';
export { AiRoute, AiPicker, AiEnvBuilder, AiDomains } from './ai';
export { UpgradePath, UpgradeLinks, Shift, Swap, Checklist, EngineMap, WorkerPlanner, Symptoms, Symptom, PgPlan, PgConnect, StartCheck, RollbackPlanner } from './upgrades';

/* The numbered sections of the page, in order. Ids match the headings. */
const STEPS = [
  ['prepare', 'Get Ready'],
  ['try', 'Try It'],
  ['deploy', 'Deploy'],
  ['configure', 'Configure'],
  ['ai', 'Set Up AI'],
  ['upgrade', 'Upgrade'],
];

export const DeploySteps = () => <StageNav stages={STEPS} label="Steps on this page" />;
