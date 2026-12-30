import React from 'react';
import { useQuery } from '@tanstack/react-query';

import { getSvgIcon as untypedGetSvgIcon } from '@/_helpers/appUtils';
import { installedPluginsQueryOptions } from '@/_services/plugins.queries';

// Untyped JS: TS infers `iconFile` as `undefined` from its default, but it takes the base64 SVG of a plugin logo.
const getSvgIcon = untypedGetSvgIcon as (
  key: string,
  height: number,
  width: number,
  iconFile?: string
) => React.ReactNode;

interface DataSourceIconProps {
  /** Data source kind: "postgresql", "restapi"... Any case; undefined renders nothing. */
  kind?: string;
  size: number;
  /** Base64 SVG of a marketplace plugin's logo, when the caller already has it. */
  iconData?: string;
  /** Marketplace plugin id, when the caller has no logo: it is looked up from the installed plugins. */
  pluginId?: string | null;
  /** The workspace's sample data source: it shows the ToolJet logo, not the icon of the kind it is built on (Postgres). */
  isSample?: boolean;
}

// One icon rule for the data sources list, the Select datasource cards and the detail form (as on the old pages):
// the sample data source shows the ToolJet logo; else a plugin's uploaded logo wins, else the built-in icon for the lower-cased kind.
export default function DataSourceIcon({ kind, size, iconData, pluginId, isSample }: DataSourceIconProps) {
  if (isSample) return <img src="assets/images/tj-logo.svg" alt="" style={{ height: size, width: size }} />;
  // A separate component so the plugins query (and its QueryClient) is needed only when a logo must be looked up.
  if (pluginId && !iconData) return <InstalledPluginIcon kind={kind} size={size} pluginId={pluginId} />;

  return <>{getSvgIcon(kind?.toLowerCase() ?? '', size, size, iconData)}</>;
}

function InstalledPluginIcon({
  kind,
  size,
  pluginId,
}: Required<Pick<DataSourceIconProps, 'pluginId'>> & DataSourceIconProps) {
  const { data: plugins } = useQuery(installedPluginsQueryOptions());

  const iconData = plugins?.find((plugin) => plugin.id === pluginId)?.iconFile?.data;

  return <>{getSvgIcon(kind?.toLowerCase() ?? '', size, size, iconData)}</>;
}
