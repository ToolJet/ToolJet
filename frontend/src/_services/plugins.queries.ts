import { queryOptions } from '@tanstack/react-query';

import { pluginsService } from '@/_services/plugins.service';

export interface InstalledPlugin {
  id?: string;
  name: string;
  kind: string;
  /** Base64 SVG of the plugin's logo. */
  iconFile?: { data?: string };
  [key: string]: unknown;
}

// Installed marketplace plugins: the catalog's Plugins section and the list's plugin logos (a list row carries only `plugin_id`).
// Plugins change rarely, so rows mounting while scrolling reuse the cached list instead of refetching it.
export const installedPluginsQueryOptions = () =>
  queryOptions<InstalledPlugin[]>({
    queryKey: ['global-data-source-plugins'],
    queryFn: async () => {
      const { data = [] } = await pluginsService.findAll();
      return data;
    },
    staleTime: 5 * 60 * 1000,
  });
