import { useEffect, useMemo, useRef, useState } from 'react';
import moment from 'moment';
import { shallow } from 'zustand/shallow';
import useStore from '@/AppBuilder/_stores/store';
import { fetchMenuApps } from './menuAppsRequest';
import { ALL_APPS_TYPE, evaluateAllAppsHidden, expandAllAppsNavItems } from '@/AppBuilder/_helpers/allAppsNavItems';
import { DYNAMIC_TYPE, expandDynamicNavItems } from '@/AppBuilder/_helpers/dynamicNavItems';
import { isSdkComponentType } from '@/AppBuilder/_helpers/sdkComponentTypes';
import { componentTypes } from '@/AppBuilder/WidgetManager';

const NO_PAGES = [];

// A component's action handles, as the Event Manager lists them. `undefined` for pack and library
// components, whose actions arrive with their manifest, so a dynamic item can't check them yet.
export const getComponentActions = (componentId, moduleId) => {
  const type = useStore.getState().getComponentDefinition(componentId, moduleId)?.component?.component;
  if (isSdkComponentType(type)) return undefined;
  return (componentTypes.find((componentType) => componentType.component === type)?.actions ?? []).map(
    (action) => action.handle
  );
};

/**
 * The menu-apps list (released apps the viewer can open) when `enabled`, else `null`; also `null`
 * until it loads. The editor asks for the signed-in user's list; viewing the app asks by its slug.
 */
export const useMenuApps = (moduleId, enabled) => {
  const currentAppId = useStore((state) => state.appStore.modules[moduleId]?.app?.appId);
  const currentAppSlug = useStore((state) => state.appStore.modules[moduleId]?.app?.slug);
  const currentMode = useStore((state) => state.modeStore.modules[moduleId]?.currentMode);
  const listSlug = currentMode === 'view' ? currentAppSlug : undefined;
  const [menuApps, setMenuApps] = useState(null);

  useEffect(() => {
    if (!enabled || !currentMode) return;
    let cancelled = false;
    fetchMenuApps(currentAppId, { slug: listSlug }).then((apps) => {
      if (!cancelled) setMenuApps(apps);
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, currentAppId, currentMode, listSlug]);

  return menuApps;
};

/**
 * The page menu's items, with every "All apps" item expanded into links to the released
 * apps the viewer can open, and every "Dynamic nav items" item into its entries for this device. The editor asks for the signed-in user's list. Viewing the app
 * asks by its slug, so a visitor who is not signed in to its workspace still gets its public apps.
 */
export const useMenuPages = (moduleId = 'canvas', { isMobile = false } = {}) => {
  const pages = useStore((state) => state.modules[moduleId]?.pages ?? NO_PAGES, shallow);
  const hasAllAppsItem = pages.some((page) => page?.type === ALL_APPS_TYPE);
  const hasDynamicItem = pages.some((page) => page?.type === DYNAMIC_TYPE);
  const readsValues = hasAllAppsItem || hasDynamicItem;
  const currentAppId = useStore((state) => state.appStore.modules[moduleId]?.app?.appId);
  const currentMode = useStore((state) => state.modeStore.modules[moduleId]?.currentMode);
  // Only an "All apps" item's hide expression and a dynamic item's items read these. Without
  // one, subscribing would re-render the menu on every component value change (each keystroke).
  const exposedValues = useStore((state) =>
    readsValues ? state.resolvedStore.modules[moduleId]?.exposedValues : null
  );
  const componentIds = useStore((state) => (readsValues ? state.modules[moduleId]?.componentNameIdMapping : null));
  const queryIds = useStore((state) => (readsValues ? state.modules[moduleId]?.queryNameIdMapping : null));
  const currentAppSlug = useStore((state) => state.appStore.modules[moduleId]?.app?.slug);
  // Dynamic items need it for their `app` entries.
  const menuApps = useMenuApps(moduleId, readsValues);
  const loggedErrors = useRef(new Set());

  return useMemo(() => {
    if (!readsValues) return pages;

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

    const withApps = expandAllAppsNavItems(pages, menuApps, { currentAppId, currentAppSlug, isHidden });
    const { pages: expanded, warnings } = expandDynamicNavItems(withApps, {
      exposedValues,
      componentIds,
      queryIds,
      componentActions: (componentId) => getComponentActions(componentId, moduleId),
      isMobile,
      menuApps,
      currentAppId,
      currentAppSlug,
    });

    if (currentMode !== 'view') {
      const logOnce = (key, name, message) => {
        if (loggedErrors.current.has(key)) return;
        loggedErrors.current.add(key);
        useStore.getState().debugger?.log?.({
          logLevel: 'error',
          type: 'navigation',
          kind: 'page-nav',
          key: `[Page ${name.replace(/ /g, '_')}]`,
          errorTarget: 'Pages',
          error: { message, description: JSON.stringify(String(message), null, 2) },
          strace: 'app_level',
          timestamp: moment().toISOString(),
        });
      };
      for (const { item, error } of errors) {
        logOnce(
          `${item.id}:${item.hidden?.value}:${error?.message}`,
          item.name,
          `Hide expression failed, so the affected apps are hidden: ${error?.message ?? error}`
        );
      }
      for (const { sourceItemId, label, message } of warnings) {
        const item = pages.find((page) => page?.id === sourceItemId);
        logOnce(`${sourceItemId}:${label}:${message}`, item?.name ?? label, `${label}: ${message} Skipped.`);
      }
    }

    return expanded;
  }, [
    moduleId,
    readsValues,
    isMobile,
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
