import React, { useMemo, useState } from 'react';
import { shallow } from 'zustand/shallow';
import useStore from '@/AppBuilder/_stores/store';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import CodeHinter from '@/AppBuilder/CodeEditor';
import { DYNAMIC_TYPE, expandDynamicNavItems } from '@/AppBuilder/_helpers/dynamicNavItems';
import { getComponentActions, useMenuApps } from '@/AppBuilder/AppCanvas/PageMenu/useMenuPages';

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
export const entryCountLabel = (count) => (count === 1 ? '1 entry' : `${count} entries`);

/**
 * What one dynamic item resolves to right now, as the desktop menu would show it: its entries and
 * the warnings for what was skipped. `items` overrides the saved Items, so the panel previews a draft.
 */
export const useDynamicItemPreview = (page, items = page?.items) => {
  const { moduleId } = useModuleContext();
  const pages = useStore((state) => state.modules[moduleId]?.pages ?? [], shallow);
  const exposedValues = useStore((state) => state.resolvedStore.modules[moduleId]?.exposedValues);
  const componentIds = useStore((state) => state.modules[moduleId]?.componentNameIdMapping);
  const queryIds = useStore((state) => state.modules[moduleId]?.queryNameIdMapping);
  const app = useStore((state) => state.appStore.modules[moduleId]?.app);
  const menuApps = useMenuApps(moduleId, true);

  return useMemo(() => {
    // Right after Add, the panel renders once before the item exists. Ordinary pages have no
    // sourceItemId either, so without this they would be taken for its entries.
    if (!page?.id) return { entries: [], warnings: [], pages };
    // Only this item is expanded; the other pages are there so page handles resolve.
    const others = pages.filter((p) => p?.id !== page?.id && p?.type !== DYNAMIC_TYPE);
    const { pages: expanded, warnings } = expandDynamicNavItems([...others, { ...page, items }], {
      exposedValues,
      componentIds,
      queryIds,
      componentActions: (componentId) => getComponentActions(componentId, moduleId),
      isMobile: false,
      menuApps,
      currentAppId: app?.appId,
      currentAppSlug: app?.slug,
    });
    return { entries: expanded.filter((entry) => entry?.sourceItemId === page?.id), warnings, pages };
  }, [page, items, pages, exposedValues, componentIds, queryIds, moduleId, menuApps, app]);
};

const entrySummary = (entry, entries, pages) => {
  switch (entry.type) {
    case 'default':
      return `Page · ${pages.find((p) => p.id === entry.targetPageId)?.handle}`;
    case 'app':
      return `App · ${entry.targetSlug}`;
    case 'url':
      return `URL · ${entry.openIn === 'new_tab' ? 'new tab' : 'same tab'}`;
    case 'group':
      return `Group · ${entries.filter((child) => child.pageGroupId === entry.id).length}`;
    case 'custom':
      return `Custom · ${plural(entry.dynamicEvents.length, 'action')}`;
  }
};

/** The Items field of a dynamic item, with a live preview of its entries and what was skipped. */
export const DynamicItemsSettings = ({ page }) => {
  const updatePageItems = useStore((state) => state.updatePageItems);
  // The text being typed, so the preview follows each keystroke; it saves on blur.
  const [draft, setDraft] = useState(page?.items ?? '');
  const { entries, warnings, pages } = useDynamicItemPreview(page, draft);
  const groupIds = new Set(entries.filter((entry) => entry.isPageGroup).map((entry) => entry.id));

  return (
    <div className="pb-3" data-cy="dynamic-nav-items-settings">
      <label className="form-label">Items</label>
      <CodeHinter
        initialValue={page?.items ?? ''}
        lang="javascript"
        lineNumbers={false}
        onInputChange={setDraft}
        onChange={(value) => value !== page?.items && updatePageItems(page?.id, value)}
      />
      <div className="tj-text-xxsm tw-mt-1 tw-text-[var(--text-placeholder)]">
        Array of entries, each with type and label. Types: default, url, group, custom.
      </div>
      <div className="tj-text-xsm font-weight-500 tw-mt-3 tw-mb-1" data-cy="dynamic-nav-items-preview-title">
        {`Resolves to ${entryCountLabel(entries.length)}`}
        {warnings.length > 0 && ` · ${plural(warnings.length, 'warning')}`}
      </div>
      {entries.map((entry) => (
        <div
          key={entry.id}
          className={`tw-flex tw-justify-between tw-gap-2 tj-text-xsm tw-py-[2px] ${groupIds.has(entry.pageGroupId) ? 'tw-pl-4' : ''}`}
        >
          <span className="tw-truncate">{entry.name}</span>
          <span className="tw-shrink-0 tw-text-[var(--text-placeholder)]">{entrySummary(entry, entries, pages)}</span>
        </div>
      ))}
      {warnings.map((warning, index) => (
        <div
          key={`${warning.label}:${warning.message}:${index}`}
          className="tw-mt-2 tw-rounded-[6px] tw-p-2 tj-text-xxsm tw-bg-[var(--background-warning-weak)]"
          data-cy="dynamic-nav-items-warning"
        >
          <div className="font-weight-500">{warning.label}</div>
          <div>{warning.message}</div>
          <div className="tw-text-[var(--text-placeholder)]">Skipped; the rest still runs. Logged to Debugger.</div>
        </div>
      ))}
    </div>
  );
};
