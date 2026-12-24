import { isQueryLibraryEnabled } from '@/AppBuilder/QueryLibrary/queryLibraryApp';
import React, { useState, useRef, useEffect } from 'react';
import cx from 'classnames';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Copy, Lock, Pencil, Trash2, Waypoints } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DATA_SOURCE_TYPE, INLINE_AI_FEATURES_ENABLED } from '@/_helpers/constants';
import {
  ABORT_UNSUPPORTED_KINDS,
  AI_QUERY_SUPPORTED_KINDS,
  TRANSFORMATION_DISABLED_KINDS,
} from '@/AppBuilder/QueryManager/constants';
import { shallow } from 'zustand/shallow';
import { ToolTip } from '@/_components';
import { canDeleteDataSource, canReadDataSource, canUpdateDataSource } from '@/_helpers';
import { authenticationService } from '@/_services';
import { isTooljetDbQueryLocked } from '@/TooljetDatabase/tableActionState';
import useStore from '@/AppBuilder/_stores/store';
import {
  isQueryLibraryMode,
  viewedLibraryDraft,
  isLibraryQueryLocked,
} from '@/AppBuilder/_stores/slices/queryLibrarySlice';
import { useContainerWidth } from '@/_hooks/useContainerWidth';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import { Button as ButtonComponent } from '@/components/ui/Button/Button';
import posthogHelper from '@/modules/common/helpers/posthogHelper';
import { useAppDataStore } from '@/_stores/appDataStore';
import TooljetAi from '@/_ui/Icon/solidIcons/TooljetAI';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import { useIsAiBlockedOnDefaultBranch } from '@/_hooks/useIsAiBlockedOnDefaultBranch';
import { useWriteQueryEntry } from '@/AppBuilder/QueryManager/_hooks/useWriteQueryEntry';
import { useScriptQueriesHidden } from '@/AppBuilder/QueryManager/_hooks/useScriptQueriesHidden';
import SaveIndicator from '@/AppBuilder/Header/SaveIndicator';
import LibraryVersionDropdown from '@/AppBuilder/QueryLibrary/LibraryVersionDropdown';
import QueryLibraryBadge from '@/AppBuilder/QueryLibrary/QueryLibraryBadge';
import DataSourceIcon from './DataSourceIcon';
import { libraryIconSource } from '@/AppBuilder/_utils/libraryQuery';
import { getPanelCloseLabel } from '@/AppBuilder/panelLayout';
import PanelHeader from '@/AppBuilder/Shared/Panel/PanelHeader';
import PanelIconButton from '@/AppBuilder/Shared/Panel/PanelIconButton';
import PanelDocumentationLink from '@/AppBuilder/Shared/Panel/PanelDocumentationLink';
import { DataSourceTypes } from '@/modules/common/components/DataSourceComponents';
import { getQueryDocumentation } from '@/AppBuilder/QueryManager/utils';
import { QueryInlineNameEditor } from './QueryInlineNameEditor';
import { getQueryDocumentationPresentation } from './QueryRename.utils';

const ICON_ONLY_BUTTON_BREAKPOINT = 700;
const HEADER_CONTROL_CLASS = 'query-header-control';

// Clicking Run or Preview blurs the field being typed in, and the code editors commit a typed value
// on blur in a zero-delay timer. Waiting one timer tick lets that commit land before the query runs.
const afterPendingEdit = (fn) => setTimeout(fn, 0);

export const QueryManagerHeader = ({ darkMode, setActiveTab, activeTab }) => {
  const { moduleId, isModuleEditor } = useModuleContext();
  const updateQuerySuggestions = useStore((state) => state.queryPanel.updateQuerySuggestions);
  const previewQuery = useStore((state) => state.queryPanel.previewQuery);
  const renameQuery = useStore((state) => state.dataQuery.renameQuery);
  const checkExistingQueryName = useStore((state) => state.dataQuery.checkExistingQueryName);
  const selectedQuery = useStore((state) => state.queryPanel.selectedQuery);
  const selectedDataSource = useStore((state) => state.queryPanel.selectedDataSource);
  const showCreateQuery = useStore((state) => state.queryPanel.showCreateQuery);
  const setShowCreateQuery = useStore((state) => state.queryPanel.setShowCreateQuery);
  const setActiveRightSideBarTab = useStore((state) => state.setActiveRightSideBarTab);
  const setRightSidebarOpen = useStore((state) => state.setRightSidebarOpen);
  const queryName = selectedQuery?.name ?? '';
  const shouldFreeze = useStore((state) => state.getShouldFreeze(false, isModuleEditor));
  const isQueryLibrary = useStore((state) => isQueryLibraryMode(state));
  // Only a library query's draft can be renamed; the server refuses it while a saved version is shown.
  const isLibraryLocked = useStore((state) => isLibraryQueryLocked(state, state.queryPanel.selectedQuery?.id));

  const librarySave = useStore(
    (state) => ({
      isSaving: state.queryLibrary.isSaving,
      saveError: state.queryLibrary.saveError,
    }),
    shallow
  );
  const draftId = useStore((state) => viewedLibraryDraft(state, state.queryPanel.selectedQuery?.id)?.id);
  const retryDraftSave = useStore((state) => state.dataQuery.retryLibraryDraftSave);
  const retryLibrarySaves = () => retryDraftSave(selectedQuery?.id, draftId);
  const headerRef = useRef(null);
  const headerWidth = useContainerWidth(headerRef);

  useEffect(() => {
    if (selectedQuery?.name) {
      setShowCreateQuery(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedQuery?.name]);

  const executeQueryNameUpdation = (newName) => {
    const { name } = selectedQuery;
    if (name === newName || !newName) {
      return false;
    }

    const isNewQueryNameAlreadyExists = checkExistingQueryName(newName);
    if (isNewQueryNameAlreadyExists) {
      return 'Query name already exists';
    }

    if (newName) {
      renameQuery(selectedQuery?.id, newName);
      updateQuerySuggestions(name, newName);
      return '';
    }
  };

  const buttonLoadingState = (loading, disabled = false) => {
    return cx(
      `${loading ? (darkMode ? 'btn-loading' : 'button-loading') : ''}`,
      { 'theme-dark ': darkMode },
      { disabled: disabled || !selectedDataSource }
    );
  };

  const { appId } = useAppDataStore(
    (state) => ({
      appId: state?.appId,
    }),
    shallow
  );

  const previewButtonOnClick = () => afterPendingEdit(previewLatestQuery);
  const previewLatestQuery = () => {
    const { selectedQuery } = useStore.getState().queryPanel;
    const _options = { ...selectedQuery.options };
    posthogHelper.captureEvent('click_preview', { dataSource: selectedDataSource?.kind, appId });
    const query = {
      data_source_id: selectedDataSource.id === 'null' ? null : selectedDataSource.id,
      pluginId: selectedDataSource.pluginId,
      options: _options,
      kind: selectedDataSource.kind,
      name: queryName,
      id: selectedQuery?.id,
    };
    previewQuery(query, false, undefined, moduleId).catch(({ error, data }) => {
      console.log(error, data);
    });
  };

  const closeQueryPanel = () => {
    setActiveRightSideBarTab(null);
    setRightSidebarOpen(false);
  };

  const iconOnly = headerWidth > 0 && headerWidth < ICON_ONLY_BUTTON_BREAKPOINT;
  const dataSourceMeta = DataSourceTypes.find((source) => source.kind === selectedDataSource?.kind);
  const queryDocumentation = getQueryDocumentation({ dataSourceMeta, selectedDataSource });
  const docPresentation = getQueryDocumentationPresentation();
  const showQueryActions = !(selectedQuery === null || showCreateQuery);

  return (
    <div className="query-manager-header" ref={headerRef}>
      <PanelHeader
        divider={false}
        titleClassName="query-manager-header__title"
        title={
          selectedQuery && (
            <>
              {/* The kind it runs, as in the query list. The data source carries a plugin's icon file. */}
              <span className="tw-flex tw-shrink-0 tw-items-center tw-mr-2" data-cy="query-header-icon">
                <DataSourceIcon
                  source={libraryIconSource(selectedQuery) ?? selectedDataSource ?? selectedQuery}
                  height={16}
                />
              </span>
              <NameInput
                onInput={executeQueryNameUpdation}
                selectedQuery={selectedQuery}
                value={queryName}
                isDiabled={shouldFreeze || isLibraryLocked}
              />
              <QueryLibraryBadge query={selectedQuery} />
              {/* Beside the name, as the app header shows it beside the app name. */}
              {isQueryLibrary && (
                <span className="tw-flex tw-shrink-0 tw-items-center tw-ml-2 tw-font-body-default">
                  <SaveIndicator {...librarySave} onRetry={retryLibrarySaves} />
                </span>
              )}
            </>
          )
        }
        // The Query Library page shows the editor permanently: nothing to close.
        onClose={isQueryLibrary ? undefined : closeQueryPanel}
        closeLabel={getPanelCloseLabel('query')}
        closeDataCy="query-configuration-close-button"
      >
        {selectedQuery && isQueryLibrary && <LibraryVersionDropdown queryId={selectedQuery.id} darkMode={darkMode} />}
        {queryDocumentation && (
          <PanelDocumentationLink
            href={queryDocumentation.href}
            label={queryDocumentation.label}
            dataCy="query-documentation-link"
            placement={docPresentation.tooltipPlacement}
            tooltipClassName={docPresentation.tooltipClassName}
          />
        )}
        {showQueryActions && (
          <QueryHeaderOptionsMenu
            selectedQuery={selectedQuery}
            appId={appId}
            darkMode={darkMode}
            disabled={shouldFreeze}
          />
        )}
      </PanelHeader>
      {selectedQuery && (
        <div className="query-manager-tabs-row">
          <QueryTabs
            kind={selectedQuery.kind}
            transformationOn={!!selectedQuery.options?.enableTransformation}
            hideSettings={isQueryLibrary}
            activeTab={activeTab}
            setActiveTab={setActiveTab}
          />
          {showQueryActions && (
            <div className="query-manager-tabs-actions">
              {INLINE_AI_FEATURES_ENABLED && <GenerateQueryButton compact={iconOnly} />}
              <AbortButton />
              <RunButton buttonLoadingState={buttonLoadingState} compact={iconOnly} />
              {/* In the library, Run and Preview make the same request and fill the same preview pane: one button. */}
              {!isQueryLibrary && (
                <PreviewButton
                  disabled={shouldFreeze}
                  onClick={previewButtonOnClick}
                  buttonLoadingState={buttonLoadingState}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const QueryHeaderOptionsMenu = ({ selectedQuery, appId, darkMode, disabled }) => {
  const duplicateQuery = useStore((state) => state.dataQuery.duplicateQuery);
  const deleteDataQuery = useStore((state) => state.queryPanel.deleteDataQuery);
  const setPreviewData = useStore((state) => state.queryPanel.setPreviewData);
  const setNameInputFocused = useStore((state) => state.queryPanel.setNameInputFocused);
  const toggleQueryPermissionModal = useStore((state) => state.queryPanel.toggleQueryPermissionModal);
  const setEntityToViewDependencies = useStore((state) => state.setEntityToViewDependencies);
  const hasAppPermissionQuery = useStore((state) => state?.license?.featureAccess?.appPermissionQuery ?? false);
  // The library page has no app: no dependency graph to show and no app permissions to set (QA QL-07).
  const inLibrary = useStore(isQueryLibraryMode);

  const actions = [
    {
      label: 'Rename',
      icon: Pencil,
      dataCy: 'query-header-rename-button',
      onSelect: () => setNameInputFocused(true),
    },
    {
      label: 'Duplicate',
      icon: Copy,
      dataCy: 'query-header-duplicate-button',
      onSelect: () => {
        duplicateQuery(selectedQuery.id, appId);
        setPreviewData(null);
      },
    },
    !inLibrary && {
      label: 'View dependencies',
      icon: Waypoints,
      dataCy: 'query-header-view-dependencies-button',
      onSelect: () => setEntityToViewDependencies?.({ kind: 'query', id: selectedQuery.id }),
    },
    !inLibrary && {
      label: 'Query permission',
      icon: Lock,
      dataCy: 'query-header-permission-button',
      disabledReason: !hasAppPermissionQuery
        ? "You don't have access to query permissions. Upgrade your plan to access this feature."
        : null,
      enterprise: !hasAppPermissionQuery,
      onSelect: () => {
        if (!hasAppPermissionQuery) return;
        toggleQueryPermissionModal(true);
      },
    },
    {
      label: 'Delete',
      icon: Trash2,
      dataCy: 'query-header-delete-button',
      destructive: true,
      onSelect: () => deleteDataQuery(selectedQuery.id),
    },
  ].filter(Boolean);

  return (
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <PanelIconButton
          label="Query options"
          leadingIcon="ellipsis-vertical"
          size="medium"
          isLucid
          disabled={disabled}
          data-cy="query-options-button"
        />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          className={cx('popover page-header-options', { 'dark-theme': darkMode })}
        >
          <div className="list-item-popover-body">
            {actions.map(({ label, icon: MenuIcon, dataCy, destructive, enterprise, disabledReason, onSelect }) => (
              <ToolTip key={label} message={disabledReason ?? label} placement="left" show={Boolean(disabledReason)}>
                <DropdownMenu.Item
                  className="list-item-popover-option"
                  data-cy={dataCy}
                  disabled={Boolean(disabledReason)}
                  aria-label={label}
                  onSelect={onSelect}
                >
                  <span className="list-item-popover-menu-option-icon">
                    <MenuIcon
                      size={16}
                      color={
                        disabledReason
                          ? 'var(--icon-disabled)'
                          : destructive
                            ? 'var(--icon-danger)'
                            : 'var(--icon-weak)'
                      }
                    />
                  </span>
                  <span
                    className={cx('list-item-option-menu-label', {
                      'tw-text-editor-text-danger': destructive && !disabledReason,
                      'color-disabled': disabledReason,
                    })}
                  >
                    {label}
                  </span>
                  {enterprise && <SolidIcon width={16} name="enterprisecrown" className="mx-1" />}
                </DropdownMenu.Item>
              </ToolTip>
            ))}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
};

// Setup, Transformation and Settings: one Tab stop, the arrow keys (and Home / End) move between tabs.
const QueryTabs = ({ kind, transformationOn, hideSettings, activeTab, setActiveTab }) => {
  const scriptQueriesHidden = useScriptQueriesHidden();
  const tabs = [
    { id: 1, label: 'Setup' },
    {
      id: 2,
      label: 'Transformation',
      // A React builder app hides it too, unless the query already has one on: the tab is where it's turned off.
      hidden: TRANSFORMATION_DISABLED_KINDS.has(kind) || (scriptQueriesHidden && !transformationOn),
    },
    // Library queries have no triggers, notifications or events of their own.
    { id: 3, label: 'Settings', hidden: hideSettings },
  ].filter((tab) => !tab.hidden);

  const onKeyDown = (event) => {
    const index = tabs.findIndex((tab) => tab.id === activeTab);
    const next = {
      ArrowRight: (index + 1) % tabs.length,
      ArrowLeft: (index - 1 + tabs.length) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActiveTab(tabs[next].id);
    event.currentTarget.querySelectorAll('[role="tab"]')[next]?.focus();
  };

  return (
    <div className="query-manager-tabs" role="tablist" aria-label="Query sections" onKeyDown={onKeyDown}>
      {tabs.map((tab) => (
        <button
          type="button"
          key={tab.id}
          role="tab"
          aria-selected={activeTab === tab.id}
          tabIndex={activeTab === tab.id ? 0 : -1}
          className={cx('query-manager-tab', { 'is-active': activeTab === tab.id })}
          data-cy={`query-tab-${tab.label.toLowerCase()}`}
          onClick={() => setActiveTab(tab.id)}
        >
          <span className="query-manager-tab-label">{tab.label}</span>
        </button>
      ))}
    </div>
  );
};

const NameInput = ({ onInput, value, isDiabled, selectedQuery }) => {
  const { isModuleEditor } = useModuleContext();
  const shouldFreeze = useStore((state) => state.getShouldFreeze(false, isModuleEditor));
  const isFocused = useStore((state) => state.queryPanel.nameInputFocused, shallow);
  const setIsFocused = useStore((state) => state.queryPanel.setNameInputFocused, shallow);
  const selectedDataSourceScope = useStore((state) => state.queryPanel.selectedDataSource?.scope, shallow);
  const hasPermissions =
    !isTooljetDbQueryLocked(authenticationService.currentSessionValue, selectedQuery) &&
    (selectedDataSourceScope === 'global'
      ? canUpdateDataSource(selectedQuery?.data_source_id) ||
        canReadDataSource(selectedQuery?.data_source_id) ||
        canDeleteDataSource()
      : true);
  return (
    <div data-param="name" className="query-name-breadcrum d-flex align-items-center ms-1">
      <QueryInlineNameEditor
        value={value}
        isEditing={isFocused}
        onEditingChange={setIsFocused}
        onSave={onInput}
        disabled={isDiabled || shouldFreeze || !hasPermissions}
      />
    </div>
  );
};

const RunButton = ({ buttonLoadingState, compact }) => {
  const libraryEnabled = useStore((state) => isQueryLibraryEnabled(state.license.featureAccess));
  const isQueryLibrary = useStore(isQueryLibraryMode);
  const selectedQuery = useStore((state) => state.queryPanel.selectedQuery);
  const runQuery = useStore((state) => state.queryPanel.runQuery);
  const isInDraft = selectedQuery?.status === 'draft';
  const isLoading = useStore(
    (state) => state.resolvedStore.modules.canvas.exposedValues.queries[selectedQuery?.id]?.isLoading ?? false
  );
  const isPreviewQueryLoading = useStore((state) => state.queryPanel.isPreviewQueryLoading);
  const isActive = isLoading || isPreviewQueryLoading;
  const isMac = typeof navigator !== 'undefined' && navigator?.userAgent?.toLowerCase().includes('mac');

  const label = isQueryLibrary ? 'Preview' : 'Run';
  const shortcutDisplay = `${label} query ${isMac ? '⌘↩' : 'Ctrl+Enter'}`;
  const width = isQueryLibrary ? (isMac ? '!tw-w-[112px]' : '!tw-w-[144px]') : isMac ? '!tw-w-[88px]' : '!tw-w-[120px]';
  return (
    <span>
      <ToolTip message={shortcutDisplay} placement="bottom" trigger={['hover']} show={true} tooltipClassName="">
        <ButtonComponent
          isLucid
          size="medium"
          variant="secondary"
          onClick={() =>
            afterPendingEdit(() => {
              const { id, name } = useStore.getState().queryPanel.selectedQuery ?? {};
              runQuery(id, name, undefined, 'edit', {}, true, undefined, true);
            })
          }
          leadingIcon="play"
          aria-label={`${label} query`}
          disabled={isInDraft || isActive || ((isQueryLibrary || selectedQuery?.kind === 'library') && !libraryEnabled)}
          isLoading={isLoading}
          iconOnly={compact}
          className={cx(HEADER_CONTROL_CLASS, !compact && width)}
          data-cy="query-run-button"
        >
          {!compact && (
            <>
              {label}
              <span className="query-manager-btn-shortcut">{isMac ? '⌘↩' : 'Ctrl+Enter'}</span>
            </>
          )}
        </ButtonComponent>
      </ToolTip>
    </span>
  );
};

const GenerateQueryButton = ({ compact }) => {
  const selectedDataSource = useStore((state) => state.queryPanel.selectedDataSource);
  const selectedQuery = useStore((state) => state.queryPanel.selectedQuery);
  const shouldFreeze = useStore((state) => state.getShouldFreeze());
  const featureAccess = useStore((state) => state?.license?.featureAccess, shallow);
  // The hook owns the mention bookkeeping; it re-renders only when the mention is added/removed,
  // not on every keystroke.
  const { openChat, isPressed } = useWriteQueryEntry('query');
  const isAiBlockedByBranch = useIsAiBlockedOnDefaultBranch();
  const isLoading = useStore(
    (state) => state.resolvedStore.modules.canvas.exposedValues.queries[selectedQuery?.id]?.isLoading ?? false
  );
  const isPreviewQueryLoading = useStore((state) => state.queryPanel.isPreviewQueryLoading);
  const isActive = isLoading || isPreviewQueryLoading;

  if (!featureAccess?.ai) return null;
  if (!AI_QUERY_SUPPORTED_KINDS.includes(selectedDataSource?.kind)) return null;
  if (isActive) return null;

  const isRunJs = selectedDataSource?.kind === 'runjs';
  // "Write" rather than "Generate": the same button now also modifies an existing query and its
  // transformation, and "write" is the developer-facing verb for both.
  const buttonLabel = isRunJs ? 'Write custom code' : 'Write query';
  const tooltipMessage = isRunJs ? 'Write custom code with AI' : 'Write query with AI';

  return (
    <ToolTip message={tooltipMessage} placement="bottom" trigger={['hover']} show={true} tooltipClassName="">
      <span>
        <ButtonComponent
          size="medium"
          variant="ghost"
          aria-selected={isPressed}
          aria-label={buttonLabel}
          iconOnly={compact}
          className={isPressed ? '!tw-bg-button-outline-hover' : ''}
          onClick={openChat}
          disabled={shouldFreeze || isAiBlockedByBranch}
          data-cy="query-generate-button"
        >
          <TooljetAi width="14" height="14" />
          {!compact && buttonLabel}
        </ButtonComponent>
      </span>
    </ToolTip>
  );
};

const PreviewButton = ({ buttonLoadingState, onClick }) => {
  const selectedQuery = useStore((state) => state.queryPanel.selectedQuery);
  const selectedDataSource = useStore((state) => state.queryPanel.selectedDataSource);
  const hasPermissions =
    !isTooljetDbQueryLocked(authenticationService.currentSessionValue, selectedQuery) &&
    (selectedDataSource?.scope === 'global' && selectedDataSource?.type !== DATA_SOURCE_TYPE.SAMPLE
      ? canUpdateDataSource(selectedDataSource.id) || canReadDataSource(selectedDataSource.id) || canDeleteDataSource()
      : true);
  const isPreviewQueryLoading = useStore((state) => state.queryPanel.isPreviewQueryLoading);
  const isLoading = useStore(
    (state) => state.resolvedStore.modules.canvas.exposedValues.queries[selectedQuery?.id]?.isLoading ?? false
  );
  // Disable Preview while either run or preview is in flight — Abort first, then re-preview.
  // Also closes the queryAbortControllers race window for rapid re-clicks.
  const isActive = isLoading || isPreviewQueryLoading;
  const { t } = useTranslation();
  const isMac = typeof navigator !== 'undefined' && navigator?.userAgent?.toLowerCase().includes('mac');

  const shortcutDisplay = `Preview query ${isMac ? '⌘⇧↩' : 'Ctrl+Shift+Enter'}`;
  return (
    <ToolTip message={shortcutDisplay} placement="bottom" trigger={['hover']} show={true} tooltipClassName="">
      <ButtonComponent
        size="medium"
        variant="outline"
        onClick={onClick}
        disabled={!hasPermissions || isActive}
        isLoading={isPreviewQueryLoading}
        className={HEADER_CONTROL_CLASS}
        data-cy={'query-preview-button'}
      >
        Preview
      </ButtonComponent>
    </ToolTip>
  );
};

const ABORT_BUTTON_DELAY_MS = 3000;

const AbortButton = () => {
  const selectedQuery = useStore((state) => state.queryPanel.selectedQuery);
  const abortQuery = useStore((state) => state.queryPanel.abortQuery);
  const isLoading = useStore(
    (state) => state.resolvedStore.modules.canvas.exposedValues.queries[selectedQuery?.id]?.isLoading ?? false
  );
  const isPreviewQueryLoading = useStore((state) => state.queryPanel.isPreviewQueryLoading);
  const isActive = isLoading || isPreviewQueryLoading;

  const [hasExceededDelay, setHasExceededDelay] = useState(false);
  useEffect(() => {
    if (!isActive) {
      setHasExceededDelay(false);
      return;
    }
    const timer = setTimeout(() => setHasExceededDelay(true), ABORT_BUTTON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [isActive]);

  if (ABORT_UNSUPPORTED_KINDS.has(selectedQuery?.kind) || !isActive || !hasExceededDelay) return null;

  const isMac = typeof navigator !== 'undefined' && navigator?.userAgent?.toLowerCase().includes('mac');
  const shortcutDisplay = `Stop waiting for the response  ${isMac ? '⌘.' : 'Ctrl+.'}`;

  return (
    <ToolTip message={shortcutDisplay} placement="bottom" trigger={['hover']} show={true} tooltipClassName="">
      <ButtonComponent
        size="medium"
        variant="outline"
        onClick={() => abortQuery(selectedQuery?.id)}
        disabled={!isActive}
        leadingIcon="circle-slash"
        data-cy="query-abort-button"
        isLucid={true}
      >
        Abort
      </ButtonComponent>
    </ToolTip>
  );
};
