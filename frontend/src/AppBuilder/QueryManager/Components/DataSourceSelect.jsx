import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import DataSourceIcon from './DataSourceIcon';
import { getWorkspaceId, decodeEntities } from '@/_helpers/utils';
import { defaultSources, workflowDefaultSources, LIBRARY_UNSUPPORTED_KINDS } from '../constants';
import Search from '@/_ui/Icon/solidIcons/Search';
import { Tooltip } from 'react-tooltip';
import { Virtuoso } from 'react-virtuoso';
import { canCreateDataSource } from '@/_helpers';
import { isQueryLibraryEnabled } from '@/AppBuilder/QueryLibrary/queryLibraryApp';
import './../queryManager.theme.scss';
import { DATA_SOURCE_TYPE } from '@/_helpers/constants';
import useStore from '@/AppBuilder/_stores/store';
import { isQueryLibraryMode } from '@/AppBuilder/_stores/slices/queryLibrarySlice';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import { DynamicIcon } from 'lucide-react/dynamic.mjs';
import { ToolTip } from '@/_components';
import { buildDataSourceFolderGroups } from './dataSourceFolderGrouping';
import { SCRIPT_QUERY_KINDS, useScriptQueriesHidden } from '../_hooks/useScriptQueriesHidden';
import { stageLibrarySource } from './DataSourcePicker';

const ITEM_HEIGHTS = {
  'defaults-header': 40,
  'defaults-new-folder': 32,
  'defaults-item': 32,
  'folder-header': 32,
  'folder-item': 32,
  'stray-item': 32,
  'group-end': 8,
  'section-space': 8,
};

function DataSourceSelect({
  isDisabled,
  selectRef,
  closePopup,
  workflowDataSources,
  onNewNode,
  staticDataSources: defaultDataSources,
  onQueryCreate,
  skipClosePopup = false,
  allowNewFolder = false,
  onQueryStart,
  queryFoldersLicensed = true,
  folderId,
  // Workflow editor supplies its own folders (it loads getForApp into the workflow store, not the
  // app-builder one). Everywhere else the folders come straight off the app-builder store.
  dataSourceFolders: dataSourceFoldersProp,
}) {
  const dataSources = useStore((state) => state.globalDataSources);
  const globalDataSources = useStore((state) => state.globalDataSources)?.filter(
    (gds) => gds.type === DATA_SOURCE_TYPE.GLOBAL
  );
  const defaultStaticDataSources = useStore((state) => state.globalDataSources)?.filter(
    (gds) => gds.type === DATA_SOURCE_TYPE.STATIC
  );
  const storageEnabled = useStore((state) => !!state.license?.featureAccess?.storage);
  const sampleDataSource = useStore((state) => state.sampleDataSource);
  const isQueryLibrary = useStore((state) => isQueryLibraryMode(state));
  const storeDataSourceFolders = useStore((state) => state.dataSourceFolders);
  const dataSourceFolders = dataSourceFoldersProp ?? storeDataSourceFolders;
  const createFolder = useStore((state) => state.queryFolders?.createFolder);
  const currentVersionId = useStore((state) => state.currentVersionId);
  const scriptQueriesHidden = useScriptQueriesHidden();

  const [userDefinedSources, setUserDefinedSources] = useState(
    [...dataSources, ...globalDataSources, !!sampleDataSource && sampleDataSource].filter(Boolean)
  );
  const [searchTerm, setSearchTerm] = useState('');
  const [defaultsCollapsed, setDefaultsCollapsed] = useState(false);
  // Data-source folders start collapsed; a folder is shown expanded while searching so matches surface.
  const [expandedFolders, setExpandedFolders] = useState(new Set());

  const inputRef = useRef(null);
  const navigate = useNavigate();
  const createDataQuery = useStore((state) => state.dataQuery.createDataQuery);
  const setPreviewData = useStore((state) => state.queryPanel.setPreviewData);

  // Expose focus() via selectRef so callers can focus the search input
  useEffect(() => {
    if (selectRef) {
      selectRef.current = { focus: () => inputRef.current?.focus() };
    }
  }, [selectRef]);

  const queryLibraryAccess = useStore((state) => state.license.featureAccess);
  const hasCreateCallback = !!onQueryCreate;
  const handleChangeDataSource = (source) => {
    if (source.kind === 'library') {
      // A library consumer needs a query and version first: open the body card's staged picker instead of creating.
      stageLibrarySource(source);
      useStore.getState().queryPanel.setSelectedQuery(null);
      // The staged picker lives in the query editor; nothing else opens it while no query is selected.
      useStore.getState().setActiveRightSideBarTab('query');
      useStore.getState().setRightSidebarOpen(true);
      setPreviewData(null);
      if (!skipClosePopup) closePopup();
      return;
    }
    const extraProps = { callbackFunction: onQueryCreate };
    if (folderId) extraProps.folderId = folderId;
    createDataQuery(source, false, {}, 'canvas', null, extraProps);
    onQueryStart?.(useStore.getState().dataQuery.creatingQueryInProcessId);
    setPreviewData(null);
    if (!skipClosePopup) closePopup();
  };

  const handleSourceClick = (source) => {
    if (source?.id !== 'if' && source?.id !== 'agent' && workflowDataSources) {
      onNewNode(source.kind, source.id, source.plugin_id, source);
    } else if (source && (source?.id === 'if' || source?.id === 'response' || source?.id === 'agent')) {
      onNewNode(source.id);
    } else {
      handleChangeDataSource(source);
      return; // handleChangeDataSource already calls closePopup
    }
    if (!skipClosePopup) closePopup();
  };

  useEffect(() => {
    const shouldAddSampleDataSource = !!sampleDataSource;
    const allDataSources = [...dataSources, ...globalDataSources, shouldAddSampleDataSource && sampleDataSource].filter(
      Boolean
    );
    setUserDefinedSources(allDataSources);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataSources]);

  function cleanWord(word) {
    return word.replace(/default/g, '');
  }

  const handleAddClick = () => navigate(`/${getWorkspaceId()}/data-sources`);

  const handleNewFolder = () => {
    createFolder?.('New folder', currentVersionId);
    if (!skipClosePopup) closePopup();
  };

  const toggleFolder = (folderId) => {
    setExpandedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') closePopup();
  };

  const flatItems = useMemo(() => {
    const term = searchTerm.toLowerCase();

    // Defaults section
    const staticSources =
      dataSources?.filter(
        (gds) => gds.type === DATA_SOURCE_TYPE.STATIC && (gds.kind !== 'tooljetstorage' || storageEnabled)
      ) || [];
    // A query library can't hold library/runpy/workflows queries. Callback-driven menus (component Add query,
    // folder Add query) can't wait for the staged library picker; the workflow node list stages it itself.
    // A React builder app hides the script queries (RunJS, RunPy).
    const defaultsList = (workflowDataSources ? defaultDataSources || [] : staticSources).filter(
      (ds) =>
        !(hasCreateCallback && ds.kind === 'library') &&
        (ds.kind !== 'library' || isQueryLibraryEnabled(queryLibraryAccess)) &&
        (!isQueryLibrary || !LIBRARY_UNSUPPORTED_KINDS.includes(ds.kind)) &&
        (workflowDataSources || !(scriptQueriesHidden && SCRIPT_QUERY_KINDS.has(ds.kind)))
    );
    const filteredDefaults = searchTerm
      ? defaultsList.filter((ds) => {
          const displayName = workflowDataSources
            ? workflowDefaultSources[ds.name.replace(/default/g, '')]?.name || ds.name
            : defaultSources[ds.name.replace(/default/g, '')]?.name || ds.name;
          return displayName.toLowerCase().includes(term) || (ds.kind || '').toLowerCase().includes(term);
        })
      : defaultsList;
    const showNewFolder = allowNewFolder && !workflowDataSources && !!createFolder;
    const showDefaultsSection = filteredDefaults.length > 0;

    // User-defined sources — connected sources are grouped by their data-source folder (folders
    // first, then stray sources flat) instead of by kind. Same in the app builder and the workflow
    // editor's "Add new node" panel.
    const availableDataSources = workflowDataSources ? workflowDataSources : userDefinedSources;
    const nonStaticSources = availableDataSources.filter((ds) => ds.type !== DATA_SOURCE_TYPE.STATIC);
    const { folders: dsFolderGroups, stray: strayDataSources } = buildDataSourceFolderGroups(
      nonStaticSources,
      dataSourceFolders,
      searchTerm
    );

    const items = [];

    // "New folder" is a top-level action — it sits above the Defaults section, not inside it, with a
    // little breathing room above it.
    if (showNewFolder) {
      items.push({ type: 'section-space', key: 'top-space' });
      items.push({ type: 'defaults-new-folder' });
      // Divider under New folder, above Defaults.
      items.push({ type: 'group-end', key: 'new-folder-end' });
    }

    if (showDefaultsSection) {
      items.push({ type: 'defaults-header' });
      if (!defaultsCollapsed) {
        filteredDefaults.forEach((source) => {
          const displayName = workflowDataSources
            ? workflowDefaultSources[source.name.replace(/default/g, '')]?.name || source.name
            : defaultSources[source.name.replace(/default/g, '')]?.name || source.name;
          items.push({ type: 'defaults-item', source, displayName });
        });
      }
      // Divider after Defaults — always present, whether the section is expanded or collapsed.
      items.push({ type: 'group-end', key: 'defaults-end' });
    }

    // Data-source folders (collapsed by default; expanded while searching) separated by whitespace
    // only — no rules between them — then stray (unfoldered) sources as a flat list.
    dsFolderGroups.forEach(({ folder, sources }) => {
      const isExpanded = expandedFolders.has(folder.id) || !!term;
      items.push({ type: 'folder-header', folder, isExpanded });
      if (isExpanded) {
        sources.forEach((source) => items.push({ type: 'folder-item', source }));
        // Whitespace between folders — no horizontal rule.
        items.push({ type: 'group-end', key: `folder-${folder.id}-end`, noBorder: true });
      }
    });
    strayDataSources.forEach((source) => items.push({ type: 'stray-item', source }));

    // No divider directly above the external "Add new data source" row — a trailing section end
    // would draw a bottom border right against that button, so drop it.
    while (items.length && items[items.length - 1].type === 'group-end') items.pop();

    return items;
  }, [
    searchTerm,
    userDefinedSources,
    dataSources,
    defaultDataSources,
    workflowDataSources,
    hasCreateCallback,
    defaultsCollapsed,
    allowNewFolder,
    createFolder,
    isQueryLibrary,
    dataSourceFolders,
    expandedFolders,
    scriptQueriesHidden,
    storageEnabled,
  ]);

  const listHeight = useMemo(
    () =>
      Math.min(
        flatItems.reduce((sum, item) => sum + (ITEM_HEIGHTS[item.type] || 32), 0),
        448
      ),
    [flatItems]
  );

  const renderItem = (item) => {
    switch (item.type) {
      case 'defaults-header':
        return (
          <button style={accordionHeaderStyle} onClick={() => setDefaultsCollapsed((v) => !v)}>
            <span style={{ fontWeight: 500, fontSize: '12px', color: 'var(--text-default, #1b1f24)' }}>Defaults</span>
            <SolidIcon name={defaultsCollapsed ? 'TriangleUpCenter' : 'TriangleDownCenter'} width="16" height="16" />
          </button>
        );

      case 'defaults-new-folder':
        return (
          <div style={{ padding: '0 8px' }}>
            <ToolTip
              message="Keep queries organized in folders. Available on paid plans."
              placement="right"
              show={!queryFoldersLicensed}
            >
              <button
                style={{ ...itemStyle, cursor: queryFoldersLicensed ? 'pointer' : 'default' }}
                className="ds-select-item"
                onClick={queryFoldersLicensed ? handleNewFolder : undefined}
                data-cy="new-folder-ds-select"
              >
                <DynamicIcon
                  name="folder-plus"
                  size={16}
                  style={{ flexShrink: 0, color: queryFoldersLicensed ? 'var(--icon-default, #6a727c)' : '#9E9EA8' }}
                />
                <span
                  style={{
                    ...itemTextStyle,
                    flex: 1,
                    color: queryFoldersLicensed ? 'var(--text-default, #1b1f24)' : '#9E9EA8',
                  }}
                >
                  New folder
                </span>
                {!queryFoldersLicensed && <SolidIcon width={16} name="enterprisecrown" className="mx-1" />}
              </button>
            </ToolTip>
          </div>
        );

      case 'defaults-item':
        return (
          <div style={{ padding: '0 8px' }}>
            <button
              key={item.source.id || item.source.name}
              style={itemStyle}
              className="ds-select-item"
              onClick={() => handleSourceClick(item.source)}
              data-cy={`ds-${(item.source.name || '').toLowerCase()}`}
            >
              <DataSourceIcon source={item.source} height={16} />
              <span style={itemTextStyle}>{item.displayName}</span>
            </button>
          </div>
        );

      case 'folder-header':
        return (
          <div style={{ padding: '0 8px' }}>
            <button
              style={itemStyle}
              className="ds-select-item"
              onClick={() => toggleFolder(item.folder.id)}
              data-cy={`ds-folder-${String(item.folder.name).toLowerCase().replace(/\s+/g, '-')}`}
            >
              <DynamicIcon
                name={item.isExpanded ? 'folder-open' : 'folder-dot'}
                size={16}
                style={{ flexShrink: 0, color: 'var(--icon-default, #6a727c)' }}
              />
              <span style={{ ...itemTextStyle, flex: 1 }} title={decodeEntities(item.folder.name)}>
                {decodeEntities(item.folder.name)}
              </span>
            </button>
          </div>
        );

      case 'folder-item':
        return (
          <div style={{ padding: '0 8px 0 20px' }}>
            <button
              style={itemStyle}
              className="ds-select-item"
              onClick={() => handleSourceClick(item.source)}
              data-tooltip-id="tooltip-for-add-query-dd-option"
              data-tooltip-content={decodeEntities(item.source.name)}
              data-cy={`ds-${String(item.source.name).toLowerCase().replace(/\s+/g, '-')}`}
            >
              <DataSourceIcon source={item.source} height={16} />
              <span style={itemTextStyle}>{decodeEntities(item.source.name)}</span>
            </button>
          </div>
        );

      case 'stray-item':
        return (
          <div style={{ padding: '0 8px' }}>
            <button
              style={itemStyle}
              className="ds-select-item"
              onClick={() => handleSourceClick(item.source)}
              data-tooltip-id="tooltip-for-add-query-dd-option"
              data-tooltip-content={decodeEntities(item.source.name)}
              data-cy={`ds-${String(item.source.name).toLowerCase().replace(/\s+/g, '-')}`}
            >
              <DataSourceIcon source={item.source} height={16} />
              <span style={itemTextStyle}>{decodeEntities(item.source.name)}</span>
            </button>
          </div>
        );

      case 'group-end':
        return (
          <div
            style={{ height: '8px', borderBottom: item.noBorder ? 'none' : '1px solid var(--border-weak, #e4e7eb)' }}
          />
        );

      case 'section-space':
        return <div style={{ height: '8px' }} />;

      default:
        return null;
    }
  };

  return (
    <div
      // In the editor the overlay surface (Shared/Panel/panel.scss) overrides this card's look; ee
      // Workflows renders the same picker and keeps it.
      className="ds-select-card"
      style={{
        width: '268px',
        border: '1px solid var(--border-weak, #e4e7eb)',
        borderRadius: '10px',
        boxShadow: '0px 0px 1px 0px rgba(48,50,51,0.05), 0px 4px 8px 0px rgba(48,50,51,0.1)',
        background: 'var(--base, #fff)',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
      onKeyDown={handleKeyDown}
    >
      {/* Search */}
      <div style={{ padding: '8px' }}>
        {/* The panel search field (Shared/Panel/_mixins.scss panel-search-input): 32px, 8px radius. */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            boxSizing: 'border-box',
            height: '32px',
            padding: '0 12px',
            border: '1px solid var(--border-default)',
            borderRadius: '8px',
            background: 'var(--background-surface-layer-01)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '18px' }}>
            <Search width="13.33" viewBox="0 0 20 20" fill="var(--icon-default)" />
          </div>
          <input
            ref={inputRef}
            className="ds-select-search-input"
            type="text"
            placeholder="Search for data source"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            disabled={isDisabled}
            style={{
              flex: 1,
              border: 'none',
              outline: 'none',
              background: 'transparent',
              fontSize: '12px',
              color: 'var(--text-default, #1b1f24)',
              lineHeight: '18px',
            }}
          />
        </div>
      </div>

      {/* Divider */}
      <div style={{ height: '1px', background: 'var(--border-weak, #e4e7eb)', flexShrink: 0 }} />

      {/* Virtualized list */}
      <Tooltip id="tooltip-for-add-query-dd-option" className="tooltip query-manager-ds-select-tooltip" />
      <Virtuoso
        className="tj-scrollbar"
        style={{ height: listHeight }}
        data={flatItems}
        itemKey={(_, item) =>
          item.type === 'folder-item'
            ? `folder-item-${item.source.id}`
            : item.type === 'stray-item'
              ? `stray-${item.source.id}`
              : item.type === 'folder-header'
                ? `folder-header-${item.folder.id}`
                : item.type === 'group-end' || item.type === 'section-space'
                  ? item.key
                  : `${item.type}-defaults`
        }
        itemContent={(_, item) => renderItem(item)}
      />

      {/* Add new data source — a fixed divider sits above it, regardless of the list's last item */}
      {canCreateDataSource() && (
        <div style={{ padding: '8px', borderTop: '1px solid var(--border-weak, #e4e7eb)' }}>
          <button
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              width: '100%',
              padding: '7px 12px',
              border: 'none',
              borderRadius: '6px',
              background: 'transparent',
              cursor: 'pointer',
              fontSize: '12px',
              fontWeight: 500,
              color: 'var(--text-default, #1b1f24)',
              fontFamily: 'inherit',
            }}
            className="ds-add-source-btn"
            onClick={handleAddClick}
            data-cy="landing-page-add-new-ds-button"
          >
            <SolidIcon name="plus" width="16" height="16" />
            Add new data source
          </button>
        </div>
      )}
    </div>
  );
}

const accordionHeaderStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  width: '100%',
  height: '40px',
  padding: '6px 16px',
  border: 'none',
  background: 'transparent',
  cursor: 'pointer',
  fontFamily: 'inherit',
};

const itemStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: '6px',
  width: '100%',
  padding: '6px 8px',
  border: 'none',
  background: 'transparent',
  borderRadius: '6px',
  cursor: 'pointer',
  textAlign: 'left',
  fontFamily: 'inherit',
};

const itemTextStyle = {
  fontSize: '12px',
  color: 'var(--text-default, #1b1f24)',
  lineHeight: '18px',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

export default DataSourceSelect;
