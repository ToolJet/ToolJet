import { useEffect, useMemo, useRef, useState } from 'react';
import moment from 'moment';
import { shallow } from 'zustand/shallow';
import useStore from '@/AppBuilder/_stores/store';
import { fetchMenuApps } from './menuAppsRequest';
import { ALL_APPS_TYPE, evaluateAllAppsHidden, expandAllAppsNavItems } from '@/AppBuilder/_helpers/allAppsNavItems';

const NO_PAGES = [];

/**
 * The page menu's items, with every "All apps" item expanded into links to the released
 * apps the viewer can open. The editor asks for the signed-in user's list. Viewing the app
 * asks by its slug, so a visitor who is not signed in to its workspace still gets its public apps.
 */
export const useMenuPages = (moduleId = 'canvas') => {
  const pages = useStore((state) => state.modules[moduleId]?.pages ?? NO_PAGES, shallow);
  const hasAllAppsItem = pages.some((page) => page?.type === ALL_APPS_TYPE);
  const currentAppId = useStore((state) => state.appStore.modules[moduleId]?.app?.appId);
  const currentMode = useStore((state) => state.modeStore.modules[moduleId]?.currentMode);
  // Only an "All apps" item's hide expression reads these. Without one, subscribing would
  // re-render the menu on every component value change (each keystroke in an input).
  const exposedValues = useStore((state) =>
    hasAllAppsItem ? state.resolvedStore.modules[moduleId]?.exposedValues : null
  );
  const componentIds = useStore((state) => (hasAllAppsItem ? state.modules[moduleId]?.componentNameIdMapping : null));
  const queryIds = useStore((state) => (hasAllAppsItem ? state.modules[moduleId]?.queryNameIdMapping : null));
  const [menuApps, setMenuApps] = useState([]);
  const loggedErrors = useRef(new Set());

  const currentAppSlug = useStore((state) => state.appStore.modules[moduleId]?.app?.slug);
  const listSlug = currentMode === 'view' ? currentAppSlug : undefined;

  useEffect(() => {
    if (!hasAllAppsItem || !currentMode) return;
    let cancelled = false;
    fetchMenuApps(currentAppId, { slug: listSlug }).then((apps) => {
      if (!cancelled) setMenuApps(apps);
    });
    return () => {
      cancelled = true;
    };
  }, [hasAllAppsItem, currentAppId, currentMode, listSlug]);

  return useMemo(() => {
    if (!hasAllAppsItem) return pages;

    const errors = [];
    const isHidden = (item, appContext) => {
      const { hidden, error } = evaluateAllAppsHidden(item.hidden, appContext, {
        exposedValues,
        componentIds,
        queryIds,
      });
      if (error) errors.push({ item, error });
      return hidden;
    };

    const expanded = expandAllAppsNavItems(pages, menuApps, { currentAppId, currentAppSlug, isHidden });

    if (currentMode !== 'view') {
      for (const { item, error } of errors) {
        const key = `${item.id}:${item.hidden?.value}:${error?.message}`;
        if (loggedErrors.current.has(key)) continue;
        loggedErrors.current.add(key);
        useStore.getState().debugger?.log?.({
          logLevel: 'error',
          type: 'navigation',
          kind: 'page-nav',
          key: `[Page ${item.name.replace(/ /g, '_')}]`,
          errorTarget: 'Pages',
          error: {
            message: `Hide expression failed, so the affected apps are hidden: ${error?.message ?? error}`,
            description: JSON.stringify(String(error?.message ?? error), null, 2),
          },
          strace: 'app_level',
          timestamp: moment().toISOString(),
        });
      }
    }

    return expanded;
  }, [
    hasAllAppsItem,
    pages,
    menuApps,
    currentAppId,
    currentAppSlug,
    currentMode,
    exposedValues,
    componentIds,
    queryIds,
  ]);
};
