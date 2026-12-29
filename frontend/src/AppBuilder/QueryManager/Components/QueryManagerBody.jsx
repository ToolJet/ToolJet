import React, { useEffect, useState, useRef, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import cx from 'classnames';
import { isEmpty } from 'lodash';
// eslint-disable-next-line import/no-unresolved
import { diff } from 'deep-object-diff';
import { allSources, source } from '../QueryEditors';
import { getQueryPluginSchemaForSurface, resolveQueryEditor } from '../utils';
import {
  getQueryDetailsClassName,
  getQueryDetailsStyle,
  getQueryDetailsOverflowStyle,
  isCodeQueryLayout,
  PREVIEW_PANEL,
} from '@/AppBuilder/panelLayout';
import DataSourcePicker from './DataSourcePicker';
import { Transformation } from './Transformation';
import Preview from './Preview';
import { ChangeDataSource } from './ChangeDataSource';
import { QuerySettingsToggle } from './CustomToggleSwitch';
import { customToggles, mockDataQueryAsComponent, RestAPIToggles } from '../constants';
import { DataSourceTypes } from '@/modules/common/components/DataSourceComponents';
import SuccessNotificationInputs from './SuccessNotificationInputs';
import ConfirmationInputs from './ConfirmationInputs';
import PeriodicRunInputs from './PeriodicRunInputs';
import FxButton from '@/AppBuilder/CodeBuilder/Elements/FxButton';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import ParameterList from './ParameterList';
import { deepClone } from '@/_helpers/utilities/utils.helpers';
import { DATA_SOURCE_TYPE } from '@/_helpers/constants';
import { canDeleteDataSource, canReadDataSource, canUpdateDataSource } from '@/_helpers';
import { authenticationService } from '@/_services';
import { isTooljetDbQueryLocked } from '@/TooljetDatabase/tableActionState';
import { getWorkspaceId } from '@/_helpers/utils';
import { getSubpath } from '@/_helpers/routes';
import { appendBranchName } from '@/_helpers/active-branch';
import { SquarePen } from 'lucide-react';
import useStore from '@/AppBuilder/_stores/store';
import {
  isQueryLibraryMode,
  isLibraryQueryLocked,
  viewedLibraryVersionId,
  withViewedLibraryVersion,
} from '@/AppBuilder/_stores/slices/queryLibrarySlice';
import { EventManager } from '@/AppBuilder/RightSideBar/Inspector/EventManager';
import NotificationBanner from '@/_components/NotificationBanner';
import { withEditionSpecificComponent } from '@/modules/common/helpers/withEditionSpecificComponent';
import CodeHinter from '@/AppBuilder/CodeEditor';
import { shallow } from 'zustand/shallow';

export const BaseQueryManagerBody = ({
  darkMode,
  activeTab,
  renderCopilot = null,
  renderResponseCache = null,
  surface = 'bottom',
}) => {
  const { t } = useTranslation();
  const { moduleId } = useModuleContext();
  const getResolvedValue = useStore((state) => state.getResolvedValue);
  const { isModuleEditor } = useModuleContext();
  const dataSources = useStore((state) => state.dataSources);
  const globalDataSources = useStore((state) => state.globalDataSources);
  const sampleDataSource = useStore((state) => state.sampleDataSource);
  const currentEnvironment = useStore((state) => state.selectedEnvironment);
  const paramListContainerRef = useRef(null);
  // In the library editor a saved version picked in the version dropdown is shown (read-only) in place of the draft.
  const selectedQuery = useStore((state) => withViewedLibraryVersion(state, state.queryPanel.selectedQuery), shallow);
  const viewedLibraryVersion = useStore((state) => viewedLibraryVersionId(state, state.queryPanel.selectedQuery?.id));
  const selectedDataSource = useStore((state) =>
    isQueryLibraryMode(state)
      ? state.queryPanel.resolveDataSourceForQuery(withViewedLibraryVersion(state, state.queryPanel.selectedQuery))
      : state.queryPanel.selectedDataSource
  );
  const changeDataQuery = useStore((state) => state.dataQuery.changeDataQuery);
  const updateDataQuery = useStore((state) => state.dataQuery.updateDataQuery);
  const [showLocalDataSourceDeprecationBanner, setshowLocalDataSourceDeprecationBanner] = useState(false);
  const options = useMemo(() => selectedQuery?.options, [selectedQuery]);
  const [dataSourceMeta, setDataSourceMeta] = useState(null);
  /* - Added the below line to cause re-rendering when the query is switched
       - QueryEditors are not updating when the query is switched
       - TODO: Remove the below line and make query editors update when the query is switched
       - Ref PR #6763
    */
  const [selectedQueryId, setSelectedQueryId] = useState(selectedQuery?.id);
  const librarySessionId = useStore((state) => state.queryLibrary.sessionId);
  const libraryWorkspaceId = useStore((state) => state.queryLibrary.workspaceId);
  const queryName = selectedQuery?.name ?? '';

  const editor = resolveQueryEditor({ selectedDataSource, selectedQuery });
  const ElementToRender =
    editor.type === 'none' ? null : editor.type === 'plugin' ? source : allSources[editor.componentName];

  const defaultOptions = useRef({});

  const isFreezed = useStore(
    (state) =>
      state.getShouldFreeze(false, isModuleEditor) || isLibraryQueryLocked(state, state.queryPanel.selectedQuery?.id)
  );
  const isQueryLibrary = useStore((state) => isQueryLibraryMode(state));

  useEffect(() => {
    setDataSourceMeta(
      selectedQuery?.plugin_id
        ? selectedQuery?.manifest_file?.data?.source
        : DataSourceTypes.find((source) => source.kind === selectedQuery?.kind)
    );
    setSelectedQueryId(selectedQuery?.id);
    defaultOptions.current = selectedQuery?.options && JSON.parse(JSON.stringify(selectedQuery?.options));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedQuery]);

  // Clear the focus field value from options
  const cleanFocusedFields = (newOptions) => {
    if (!defaultOptions.current) return newOptions;
    const diffFields = diff(newOptions, defaultOptions.current);
    const updatedOptions = { ...newOptions };
    Object.keys(diffFields).forEach((key) => {
      if (newOptions[key] === '' && defaultOptions.current[key] === undefined) {
        delete updatedOptions[key];
      }
    });
    return updatedOptions;
  };

  const validateNewOptions = (newOptions) => {
    // Guard against stale writes: when queries are switched rapidly, child components (e.g. DynamicSelector)
    // calls optionsChanged after the user has already moved to a different query.
    // Without this check, the old query's options would be written onto the newly selected query.
    const currentStoreQueryId = useStore.getState().queryPanel.selectedQuery?.id;
    if (currentStoreQueryId !== selectedQuery?.id) return;
    if (
      isQueryLibrary &&
      (viewedLibraryVersion !== viewedLibraryVersionId(useStore.getState(), currentStoreQueryId) ||
        librarySessionId !== useStore.getState().queryLibrary.sessionId ||
        libraryWorkspaceId !== useStore.getState().queryLibrary.workspaceId)
    )
      return;
    const updatedOptions = cleanFocusedFields(newOptions);
    updateDataQuery(
      deepClone({ ...options, ...updatedOptions }),
      moduleId,
      isQueryLibrary
        ? {
            sessionId: librarySessionId,
            workspaceId: libraryWorkspaceId,
            queryId: selectedQuery?.id,
            versionId: viewedLibraryVersion,
          }
        : undefined
    );
  };

  const optionchanged = (option, value) => {
    const newOptions = { ...options, [option]: value };
    validateNewOptions(newOptions);
  };

  const optionsChanged = (newOptions) => {
    validateNewOptions(newOptions);
  };

  const toggleOption = (option) => {
    const currentValue = selectedQuery?.options?.[option] ?? false;
    optionchanged(option, !currentValue);
  };
  const optionsChangedforParams = (newOptions) => {
    updateDataQuery(
      deepClone(newOptions),
      moduleId,
      isQueryLibrary
        ? {
            sessionId: librarySessionId,
            workspaceId: libraryWorkspaceId,
            queryId: selectedQuery?.id,
            versionId: viewedLibraryVersion,
          }
        : undefined
    );
  };

  // Add/change/remove handlers for one named list in the query options: `inputs` in the library editor,
  // `parameters` everywhere else.
  const listHandlers = (key) => ({
    handleAdd: (newItem) => {
      const prevOptions = { ...options };
      //check if name already used
      if (!prevOptions[key]?.some((item) => item.name === newItem.name)) {
        optionsChangedforParams({ ...prevOptions, [key]: [...(prevOptions[key] ?? []), newItem] });
      }
    },
    handleChange: (index, updatedItem) => {
      const prevOptions = { ...options };
      //check if name already used
      if (!prevOptions[key]?.some((item, idx) => item.name === updatedItem.name && index !== idx)) {
        const updatedItems = [...prevOptions[key]];
        updatedItems[index] = updatedItem;
        optionsChangedforParams({ ...prevOptions, [key]: updatedItems });
      }
    },
    handleRemove: (index) => {
      const prevOptions = { ...options };
      optionsChangedforParams({ ...prevOptions, [key]: prevOptions[key].filter((item, i) => index !== i) });
    },
  });
  // A library query takes inputs instead of parameters; a library consumer fills its inputs in the Library editor.
  const renderParameterLists = () => {
    if (selectedQuery?.kind === 'library') return null;
    if (isQueryLibrary) {
      const inputHandlers = listHandlers('inputs');
      return (
        <div className="tw-mb-2" data-cy="query-inputs-list">
          <ParameterList
            label="Inputs"
            idPrefix="inputs-"
            noun="input"
            parameters={options?.inputs}
            handleAddParameter={inputHandlers.handleAdd}
            handleParameterChange={inputHandlers.handleChange}
            handleParameterRemove={inputHandlers.handleRemove}
            darkMode={darkMode}
            containerRef={paramListContainerRef}
          />
        </div>
      );
    }
    const parameterHandlers = listHandlers('parameters');
    return (
      <ParameterList
        parameters={options.parameters}
        handleAddParameter={parameterHandlers.handleAdd}
        handleParameterChange={parameterHandlers.handleChange}
        handleParameterRemove={parameterHandlers.handleRemove}
        darkMode={darkMode}
        containerRef={paramListContainerRef}
      />
    );
  };
  const [previewHeight, setPreviewHeight] = useState(PREVIEW_PANEL.collapsedPx);

  const calculatePreviewHeight = (height, previewPanelExpanded) => {
    setPreviewHeight(previewPanelExpanded ? height : PREVIEW_PANEL.collapsedPx);
  };
  const renderDataSourcesList = () => {
    return (
      <div
        className={cx(`datasource-picker p-0`, {
          'disabled ': !isQueryLibrary && isFreezed,
        })}
      >
        <DataSourcePicker darkMode={darkMode} />
        <div className="pb-5" />
      </div>
    );
  };

  const renderTransformation = () => {
    if (
      dataSourceMeta?.disableTransformations ||
      selectedDataSource?.kind === 'runjs' ||
      selectedDataSource?.kind === 'runpy'
    )
      return;
    return (
      <div className={cx({ 'disabled ': isFreezed })}>
        <Transformation
          renderCopilot={(props) => renderCopilot?.({ ...props, selectedDataSource })}
          changeOption={optionchanged}
          options={options ?? {}}
          darkMode={darkMode}
          queryId={selectedQuery?.id}
        />
      </div>
    );
  };

  const handleBlur = () => {
    updateDataQuery(options);
  };

  const renderQueryElement = () => {
    return (
      <div
        className={cx({
          'disabled ': isFreezed,
          'query-code-layout': isCodeQueryLayout(surface, activeTab, selectedDataSource?.kind),
        })}
      >
        <div ref={paramListContainerRef} style={{ marginBottom: '16px' }}>
          {selectedQuery &&
            (selectedDataSource?.kind === 'runjs' ||
              selectedDataSource?.kind === 'runpy' ||
              selectedDataSource?.kind === 'tooljetdb' ||
              (selectedDataSource?.kind === 'restapi' && selectedDataSource?.type !== 'default')) && (
              <>{renderParameterLists()}</>
            )}
        </div>
        {ElementToRender && (
          <ElementToRender
            renderCopilot={(props) => renderCopilot?.({ ...props, selectedDataSource })}
            key={`${selectedQuery?.id}:${viewedLibraryVersion ?? ''}`}
            pluginSchema={getQueryPluginSchemaForSurface(selectedDataSource?.plugin?.operations_file?.data, surface)}
            selectedDataSource={selectedDataSource}
            options={selectedQuery?.options}
            optionsChanged={optionsChanged}
            optionchanged={optionchanged}
            darkMode={darkMode}
            isEditMode={true} // Made TRUE always to avoid setting default options again
            queryName={queryName}
            surface={surface}
            currentEnvironment={currentEnvironment}
            currentAppEnvironmentId={currentEnvironment?.id}
            onBlur={handleBlur} // Applies only to textarea, text box, etc. where `optionchanged` is triggered for every character change.
          />
        )}
      </div>
    );
  };

  const renderEventManager = () => {
    const queryComponent = mockDataQueryAsComponent(options?.events || []);
    return (
      <div
        className={cx('d-flex query-option-field', {
          'disabled ': isFreezed,
        })}
        data-cy="query-events-section"
      >
        <div className={`form-label`} data-cy="query-manager-events-label">
          {t('editor.queryManager.eventsHandler', 'Events')}
        </div>
        <div className="query-manager-events pb-4">
          <EventManager
            sourceId={selectedQuery?.id}
            eventSourceType="data_query" //check
            eventMetaDefinition={queryComponent.componentMeta}
            callerQueryId={selectedQueryId}
            popoverPlacement="auto"
            callerQueryName={selectedQuery?.name}
          />
        </div>
      </div>
    );
  };

  const renderTimeout = () => {
    return (
      <div
        className={cx('d-flex query-option-field', { 'disabled ': isFreezed })}
        data-param="query_timeout"
        data-cy="query-timeout-section"
        style={{ marginBottom: '16px' }}
      >
        <div className="form-label mt-2" data-cy="query-manager-timeout-label">
          {t('editor.queryManager.timeout', 'Timeout (ms)')}
        </div>
        <div className="query-manager-query-timeout">
          <CodeHinter
            theme={darkMode ? 'monokai' : 'base16-light'}
            initialValue={selectedQuery?.options?.query_timeout ?? ''}
            onChange={(value) => optionchanged('query_timeout', value)}
            cyLabel="query-timeout-input"
          />
        </div>
      </div>
    );
  };

  const renderDisableQuery = () => {
    return (
      <div
        className={cx('d-flex tw-mb-4 query-option-field', { 'disabled ': isFreezed })}
        data-param="disableQuery"
        data-cy="query-disable-section"
      >
        <div className="form-label mt-2" data-cy="query-manager-disable-label">
          {t('editor.queryManager.disableQuery', 'Disable query')}
        </div>
        <div className="flex-grow-1 tw-max-w-[460px]">
          <CodeHinter
            type="basic"
            initialValue={selectedQuery?.options?.disableQuery ?? ''}
            onChange={(value) => optionchanged('disableQuery', value)}
            placeholder="{{components.toggleswitch1.value}}"
            cyLabel="query-disable-expression"
          />
        </div>
      </div>
    );
  };

  const renderDisabledMessage = () => {
    const hasDisableExpression = !!selectedQuery?.options?.disableQuery?.trim();
    return (
      <div
        className={cx('d-flex tw-mb-4 query-option-field', { 'disabled ': isFreezed })}
        data-param="disabledMessage"
        data-cy="query-disabled-message-section"
      >
        <div className="form-label mt-2" data-cy="query-manager-disabled-message-label">
          {t('editor.queryManager.disabledMessageLabel', 'Disable message')}
        </div>
        <div
          className={cx(
            'flex-grow-1 tw-max-w-[460px]',
            hasDisableExpression ? 'tw-opacity-100' : 'tw-opacity-30 tw-pointer-events-none'
          )}
        >
          <CodeHinter
            type="basic"
            initialValue={selectedQuery?.options?.disabledMessage ?? ''}
            onChange={(value) => optionchanged('disabledMessage', value)}
            placeholder={t('editor.queryManager.queryDisabledDefault', 'This query is disabled')}
            cyLabel="query-disabled-message"
            disabled={!hasDisableExpression}
          />
        </div>
      </div>
    );
  };

  const renderQueryOptions = () => {
    return (
      <div className={cx({ 'disabled ': isFreezed })}>
        <div
          className={cx(`d-flex pb-1 tw-mb-3`, {
            'disabled ': isFreezed,
            'query-option-field': true,
          })}
          data-cy="query-triggers-section"
        >
          <div className="form-label mt-2" data-cy="query-manager-triggers-label">
            {t('editor.queryManager.settings', 'Triggers')}
          </div>
          <div className="flex-grow-1">
            {Object.keys(customToggles).map((toggle, index) => {
              const config = customToggles[toggle];
              const fxMode = config.fx ? !!selectedQuery?.options?.[config.fxKey] : false;
              const handleFxToggle = config.fx
                ? () => {
                    if (fxMode) {
                      const currentExpression = selectedQuery?.options?.[config.action];
                      let evaluated = false;
                      try {
                        evaluated = !!getResolvedValue(currentExpression, {}, moduleId);
                      } catch (e) {
                        evaluated = false;
                      }
                      optionsChanged({
                        ...options,
                        [config.action]: evaluated,
                        [config.fxKey]: false,
                      });
                    } else {
                      const currentBool = !!selectedQuery?.options?.[config.action];
                      optionsChanged({
                        ...options,
                        [config.action]: currentBool ? '{{true}}' : '{{false}}',
                        [config.fxKey]: true,
                      });
                    }
                  }
                : undefined;
              const toggleValue = fxMode ? false : !!selectedQuery?.options?.[config?.action];
              return (
                <React.Fragment key={toggle}>
                  <CustomToggleFlag
                    {...config}
                    toggleOption={toggleOption}
                    value={toggleValue}
                    index={index}
                    darkMode={darkMode}
                    queryKind={selectedQuery?.kind}
                    fxMode={fxMode}
                    onFxToggle={handleFxToggle}
                  />
                  {config.action === 'requestConfirmation' && (
                    <ConfirmationInputs
                      options={options}
                      darkMode={darkMode}
                      optionchanged={optionchanged}
                      queryName={queryName}
                    />
                  )}
                  {config.action === 'showSuccessNotification' && (
                    <SuccessNotificationInputs options={options} optionchanged={optionchanged} />
                  )}
                  {config.action === 'runPeriodically' && (
                    <PeriodicRunInputs options={options} darkMode={darkMode} optionchanged={optionchanged} />
                  )}
                </React.Fragment>
              );
            })}
            {selectedQuery?.kind === 'restapi' &&
              Object.keys(RestAPIToggles).map((toggle, index) => (
                <CustomToggleFlag
                  {...RestAPIToggles[toggle]}
                  toggleOption={toggleOption}
                  value={selectedQuery?.options?.[RestAPIToggles[toggle]?.action]}
                  index={index}
                  key={toggle}
                  darkMode={darkMode}
                />
              ))}
          </div>
        </div>
        {renderTimeout()}
        {renderResponseCache?.({ selectedQuery, optionchanged, darkMode, isFreezed })}
        {renderDisableQuery()}
        {renderDisabledMessage()}
        {renderEventManager()}
      </div>
    );
  };

  const handleEditDatasource = () => {
    const url = appendBranchName(`${getSubpath() ?? ''}/${getWorkspaceId()}/data-sources/${selectedDataSource.id}`);
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const renderChangeDataSource = () => {
    const selectableDataSources = [...dataSources, ...globalDataSources, !!sampleDataSource && sampleDataSource]
      .filter(Boolean)
      .filter((ds) => ds.kind === selectedQuery?.kind && ds.type !== DATA_SOURCE_TYPE.STATIC)
      // Hide dummy DSes from the picker — they aren't valid switch targets.
      // Keep the currently bound dummy in the list so the dropdown can render its label.
      .filter((ds) => !ds.is_dummy || ds.id === selectedDataSource?.id);
    const showEditDatasourceButton =
      selectedDataSource?.scope === 'global' &&
      selectedDataSource?.type !== DATA_SOURCE_TYPE.SAMPLE &&
      canUpdateDataSource(selectedQuery?.data_source_id);
    if (isEmpty(selectableDataSources)) {
      return '';
    }
    return (
      <>
        <div className={cx({ 'disabled ': isFreezed })} ref={paramListContainerRef}>
          {selectedQuery && !showLocalDataSourceDeprecationBanner && renderParameterLists()}
        </div>
        <div className="d-flex query-option-field" style={{ marginBottom: '16px', marginTop: '12px' }}>
          <div
            className={cx(
              'd-flex query-manager-border-color hr-text-left py-2 form-label font-weight-500 change-data-source',
              { 'disabled ': isFreezed }
            )}
            data-cy="query-manager-source-label"
          >
            Source
          </div>
          <div
            className="d-flex flex-column align-items-start"
            style={{ width: '500px' }}
            data-cy="query-manager-change-data-source"
          >
            <div className="d-flex align-items-center" style={{ gap: '8px', width: '100%' }}>
              <div className={cx('flex-grow-1', { 'disabled ': isFreezed })}>
                <ChangeDataSource
                  dataSources={selectableDataSources}
                  value={selectedDataSource}
                  onChange={(newDataSource) => {
                    changeDataQuery(newDataSource);
                  }}
                />
              </div>
              {showEditDatasourceButton && (
                <button
                  type="button"
                  onClick={handleEditDatasource}
                  data-cy="edit-datasource-button"
                  className="d-flex align-items-center justify-content-center flex-shrink-0 edit-datasource-btn"
                >
                  <SquarePen width={14} height={14} color="var(--icon-default)" />
                  Edit datasource
                </button>
              )}
            </div>
            {selectedDataSource?.is_dummy && (
              <div
                className="tw-text-editor-text-danger tw-mt-1 tw-font-body-small tw-pointer-events-auto tw-select-text tw-cursor-text"
                data-cy="query-manager-source-missing-warning"
              >
                {t(
                  'editor.queryManager.datasourceMissingPullFromGit',
                  'Data source #{{id}} is missing, pull from git to resolve this',
                  { id: selectedDataSource?.co_relation_id }
                )}
              </div>
            )}
          </div>
        </div>
      </>
    );
  };
  useEffect(() => {
    const staticDataSources = ['runjs', 'runpy', 'tooljetdb'];
    // added specific check for rest api - as it is a part of both : default and global data sources
    const showDeprecationBanner =
      selectedDataSource == null &&
      selectedQuery &&
      !staticDataSources.includes(selectedDataSource?.kind) &&
      (selectedDataSource?.kind !== 'restapi' || selectedDataSource?.type !== 'default');

    if (showDeprecationBanner) {
      setshowLocalDataSourceDeprecationBanner(true);
    } else {
      setshowLocalDataSourceDeprecationBanner(false);
    }
  }, [selectedDataSource, selectedQuery]);
  // if (selectedQueryId !== selectedQuery?.id) return;
  const hasPermissions =
    !isTooljetDbQueryLocked(authenticationService.currentSessionValue, selectedQuery) &&
    (selectedDataSource?.scope === 'global' && selectedDataSource?.type !== DATA_SOURCE_TYPE.SAMPLE
      ? canUpdateDataSource(selectedQuery?.data_source_id) ||
        canReadDataSource(selectedQuery?.data_source_id) ||
        canDeleteDataSource()
      : true);

  return (
    <div
      className={cx(getQueryDetailsClassName(surface, activeTab, selectedDataSource?.kind), {
        'tooljetdb-query-details': selectedDataSource?.kind === 'tooljetdb',
        disabled: !hasPermissions,
      })}
      style={{
        ...getQueryDetailsStyle(surface),
        ...getQueryDetailsOverflowStyle(surface, Boolean(selectedQuery), previewHeight),
      }} // 40px for preview header height
    >
      {selectedDataSource === null || !selectedQuery ? (
        showLocalDataSourceDeprecationBanner ? (
          <>
            <NotificationBanner enhanceDisabledVisibility={!hasPermissions || isFreezed} darkMode={darkMode} />
            {renderChangeDataSource()}
          </>
        ) : (
          renderDataSourcesList()
        )
      ) : (
        <>
          {selectedQuery?.data_source_id &&
            selectedDataSource?.type !== DATA_SOURCE_TYPE.STATIC &&
            activeTab === 1 &&
            renderChangeDataSource()}
          {activeTab === 1 && renderQueryElement()}
          {activeTab === 2 && renderTransformation()}
          {activeTab === 3 && !isQueryLibrary && renderQueryOptions()}
          <Preview darkMode={darkMode} calculatePreviewHeight={calculatePreviewHeight} />
        </>
      )}
    </div>
  );
};

const UNSUPPORTED_DEPENDENCY_CHANGE_KINDS = new Set(['runjs', 'runpy']);

const CustomToggleFlag = ({
  dataCy,
  action,
  translatedLabel,
  label,
  subLabel,
  value,
  toggleOption,
  darkMode,
  queryKind,
  fx,
  fxMode,
  onFxToggle,
}) => {
  const [flag, setFlag] = useState(false);
  const { t } = useTranslation();

  const isHidden = action === 'runOnDependencyChange' && UNSUPPORTED_DEPENDENCY_CHANGE_KINDS.has(queryKind);

  useEffect(() => {
    setFlag(value);
  }, [value]);

  if (isHidden) return null;

  return (
    <div data-param={action} className="query-manager-settings-toggles">
      <div className={cx({ 'toggle-fx-row': fx && onFxToggle, 'fx-active': fxMode })}>
        <QuerySettingsToggle
          dataCy={dataCy}
          isChecked={flag}
          toggleSwitchFunction={(flag) => {
            if (fxMode) return;
            setFlag((state) => !state);
            toggleOption(flag);
          }}
          action={action}
          darkMode={darkMode}
          label={t(translatedLabel, label)}
          subLabel={subLabel}
          disabled={fxMode}
        />
        {fx && onFxToggle && <FxButton active={!!fxMode} onPress={onFxToggle} dataCy={dataCy} />}
      </div>
    </div>
  );
};

const QueryManagerBody = withEditionSpecificComponent(BaseQueryManagerBody, 'Appbuilder');

export default QueryManagerBody;
