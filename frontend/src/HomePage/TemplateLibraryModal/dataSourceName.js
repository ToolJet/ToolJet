import { allManifests } from '@tooljet/plugins/client';

// Built-in sources ship no plugin manifest
const NAMES = {
  runjs: 'Run JavaScript',
  runpy: 'Run Python',
  tooljetdb: 'ToolJet Database',
  workflows: 'Workflows',
};

/** The display name of a data source kind; the kind itself when nothing knows it (an uninstalled marketplace plugin). */
export const dataSourceName = (kind) => {
  if (NAMES[kind]) return NAMES[kind];
  const sources = Object.values(allManifests ?? {}).map((manifest) => manifest['tj:source'] ?? manifest.source);
  return sources.find((source) => source?.kind === kind)?.name ?? kind;
};
