// Expands each "Dynamic nav items" item into the menu entries of its `items` array.
// Pure: the caller supplies the expression scope and the device. Same shape as allAppsNavItems.js.
import {
  extractAndReplaceReferencesFromString,
  removeNestedDoubleCurlyBraces,
  resolveCode,
} from '@/AppBuilder/_stores/utils';
import { isCurrentApp } from './allAppsNavItems';

export const DYNAMIC_TYPE = 'dynamic';
const ENTRY_TYPES = ['default', 'url', 'app', 'group', 'custom'];

/**
 * The `items` value as an array. Saved as text: JSON, or one `{{ }}` expression whose names
 * are mapped to ids here. `undefined` (no items yet, or the bound query has no data yet)
 * means nothing to show and nothing to warn about.
 */
const resolveItems = (raw, { exposedValues, componentIds, queryIds }) => {
  if (typeof raw !== 'string' || !raw.trim()) return { value: undefined, error: null };
  const text = raw.trim();

  if (!text.startsWith('{{')) {
    try {
      return { value: JSON.parse(text), error: null };
    } catch (error) {
      return { value: undefined, error: `Items is not valid JSON: ${error.message}` };
    }
  }

  const { valueWithBrackets } = extractAndReplaceReferencesFromString(text, componentIds, queryIds);
  const [value, error] = resolveCode(removeNestedDoubleCurlyBraces(valueWithBrackets.trim()), exposedValues, {}, true);
  return { value: error ? undefined : value, error: error ? (error.message ?? String(error)) : null };
};

/** Why one event can't run, or null. Names and handles only: every reference is by name. */
const eventProblem = (event, { queryIds, componentIds, componentActions, pageIdByHandle }) => {
  switch (event?.action) {
    case 'setVariable':
      return typeof event.key === 'string' && event.key ? null : 'setVariable: needs a key.';
    case 'runQuery':
      return queryIds?.[event.query] ? null : `runQuery "${event.query}": no query with this name.`;
    case 'switchPage':
      return pageIdByHandle.has(event.pageHandle)
        ? null
        : `switchPage "${event.pageHandle}": no page with this handle.`;
    case 'controlComponent': {
      const componentId = componentIds?.[event.component];
      if (!componentId) return `controlComponent "${event.component}": no component with this name.`;
      // `undefined`: the component's actions load later (pack and library components), so the name can't be checked yet.
      const actions = componentActions?.(componentId);
      return !actions || actions.includes(event.method)
        ? null
        : `controlComponent "${event.component}": it has no "${event.method}" action.`;
    }
    default:
      return `Unknown action "${event?.action}".`;
  }
};

/**
 * Entries for one dynamic item, in array order. Invalid entries and events are skipped with a
 * warning each; the rest still render. Groups nest one level; inside a nav group they are
 * listed flat, since nav groups do not nest.
 */
const entriesForItem = (item, list, context, warnings) => {
  const warn = (label, message) => warnings.push({ sourceItemId: item.id, label, message });
  const visible = (entry) => (context.isMobile ? entry.showOnMobile !== false : entry.showOnDesktop !== false);
  const insideNavGroup = !!item.pageGroupId;

  const toEntries = (entry, path, parentId, depth) => {
    const label = typeof entry?.label === 'string' && entry.label ? entry.label : null;
    const name =
      label ??
      `Entry ${path
        .split('.')
        .map((part) => Number(part) + 1)
        .join('.')}`;
    if (!entry || typeof entry !== 'object' || !ENTRY_TYPES.includes(entry.type) || !label) {
      warn(name, 'Each entry needs a label and a type of default, url, app, group or custom.');
      return [];
    }
    if (!visible(entry)) return [];

    // Generated entries reuse the All apps flag: groups render without the nav-group
    // licence and children skip the per-page hide lookup (PageGroup.jsx).
    const id = `${item.id}:dyn:${entry.id ?? path}`;
    const base = {
      id,
      handle: id,
      name: label,
      icon: entry.icon,
      pageGroupId: parentId,
      isPageGroup: false,
      disabled: false,
      isGeneratedAppLink: true,
      sourceItemId: item.id,
    };

    switch (entry.type) {
      case 'default': {
        const targetPageId = context.pageIdByHandle.get(entry.pageHandle);
        if (!targetPageId) {
          warn(label, `No page with the handle "${entry.pageHandle}".`);
          return [];
        }
        return [{ ...base, type: 'default', targetPageId }];
      }
      case 'url':
        return [{ ...base, type: 'url', url: entry.url, openIn: entry.newTab === false ? 'same_tab' : 'new_tab' }];
      case 'app': {
        // Not loaded yet: nothing to show, and nothing to warn about.
        if (!entry.appName && !entry.appSlug) {
          warn(label, 'An app entry needs appName or appSlug.');
          return [];
        }
        if (!context.menuApps) return [];
        // By name (unique per branch) or slug. A slug is the app id until the builder sets one.
        const byName = !entry.appSlug;
        const wanted = byName ? entry.appName : entry.appSlug;
        const menuApp = context.menuApps.find((app) => (byName ? app.name : app.slug) === wanted);
        if (menuApp && isCurrentApp(menuApp, context)) {
          warn(label, `"${wanted}" is this app.`);
          return [];
        }
        // The server lists only released apps this viewer can open, so a missing app may be
        // unreleased, out of reach, or misspelled; the warning can't tell which.
        if (!menuApp) {
          warn(label, `No released app ${byName ? 'named' : 'with the slug'} "${wanted}" that you can open.`);
          return [];
        }
        // The same link "All apps" generates, so a click takes the same path (pageMenuSlice).
        return [
          { ...base, type: 'app', targetSlug: menuApp.slug, openIn: entry.newTab === false ? 'same_tab' : 'new_tab' },
        ];
      }
      case 'custom': {
        const dynamicEvents = (Array.isArray(entry.events) ? entry.events : []).filter((event) => {
          const problem = eventProblem(event, context);
          if (problem) warn(label, problem);
          return !problem;
        });
        return [{ ...base, type: 'custom', dynamicEvents }];
      }
      case 'group': {
        if (depth > 0) {
          warn(label, 'Groups nest one level deep, so a group inside a group is skipped.');
          return [];
        }
        const groupId = insideNavGroup ? parentId : id;
        const children = (Array.isArray(entry.pages) ? entry.pages : []).flatMap((child, i) =>
          toEntries(child, `${path}.${i}`, groupId, depth + 1)
        );
        // A group with nothing to show on this device is hidden too.
        if (!children.length) return [];
        return insideNavGroup ? children : [{ ...base, type: 'group', isPageGroup: true }, ...children];
      }
    }
  };

  return list.flatMap((entry, i) => toEntries(entry, String(i), item.pageGroupId ?? null, 0));
};

/**
 * Replaces every dynamic item in `pages` with its entries. Returns `{ pages, warnings }`;
 * warnings are `{ sourceItemId, label, message }`, for the panel preview and the Debugger.
 * `componentActions(componentId)` lists the action handles a component has, or `undefined` when unknown.
 * `menuApps` is the menu-apps list for `app` entries; `null` while it loads.
 */
export const expandDynamicNavItems = (
  pages,
  { exposedValues, componentIds, queryIds, componentActions, isMobile, menuApps, currentAppId, currentAppSlug }
) => {
  if (!pages.some((page) => page?.type === DYNAMIC_TYPE)) return { pages, warnings: [] };

  const pageIdByHandle = new Map(
    pages
      .filter((page) => page && !page.isPageGroup && (page.type ?? 'default') === 'default')
      .map((page) => [page.handle, page.id])
  );
  const context = {
    queryIds,
    componentIds,
    componentActions,
    pageIdByHandle,
    isMobile,
    menuApps,
    currentAppId,
    currentAppSlug,
  };
  const warnings = [];

  const expanded = pages.flatMap((page) => {
    if (page?.type !== DYNAMIC_TYPE) return [page];
    const { value, error } = resolveItems(page.items, { exposedValues, componentIds, queryIds });
    if (error || (value !== undefined && !Array.isArray(value))) {
      warnings.push({
        sourceItemId: page.id,
        label: page.name,
        message: error ?? 'Items must be an array of entries.',
      });
      return [];
    }
    return value ? entriesForItem(page, value, context, warnings) : [];
  });

  return { pages: expanded, warnings };
};

/**
 * A custom entry's events as Event Manager actions, for `executeAction`. Names become ids here;
 * the events were already checked when the menu expanded, so each name is known.
 */
export const toEventActions = (events, { queryIds, componentIds }) =>
  events.map((event) => {
    switch (event.action) {
      case 'setVariable':
        return { actionId: 'set-custom-variable', key: event.key, value: event.value };
      case 'runQuery':
        return {
          actionId: 'run-query',
          queryId: queryIds?.[event.query],
          queryName: event.query,
          parameters: event.parameters,
        };
      case 'switchPage':
        return { actionId: 'switch-page', pageHandle: event.pageHandle };
      case 'controlComponent':
        return {
          actionId: 'control-component',
          componentId: componentIds?.[event.component],
          componentSpecificActionHandle: event.method,
          componentSpecificActionParams: (event.params ?? []).map((value) => ({ value })),
        };
    }
  });
