import { appVersionService } from '@/_services';
import toast from 'react-hot-toast';
import { debounce, replaceQueryOptionsEntityReferencesWithIds, isLinkedAppValid } from '../utils';
import { isQueryRunnable, serializeNestedObjectToQueryParams } from '@/_helpers/utils';
import { getHostURL, getSubpath } from '@/_helpers/routes';
import urlJoin from 'url-join';
import useStore from '@/AppBuilder/_stores/store';
import _ from 'lodash';
import * as strictMode from '@ee/modules/CodeMode/AppBuilder/Widgets/LibraryComponent/isolation/strictMode';
import { logoutAction } from '@/AppBuilder/_utils/auth';
import { runArgNames } from '@/AppBuilder/_utils/libraryQuery';
import { isCompareMuted } from '@/AppBuilder/_utils/compareFrame';
import { awaitSdkAction, getSdkActionReadiness } from '@/AppBuilder/_utils/sdkActionReadiness';
import { isSdkComponentType } from '@/AppBuilder/_helpers/sdkComponentTypes';
import { copyToClipboard } from '@/_helpers/appUtils';
import generateCSV from '@/_lib/generate-csv';
import generateFile from '@/_lib/generate-file';
import { useCallback } from 'react';
import moment from 'moment';
import { normalizeEventAction } from '@/AppBuilder/RightSideBar/Inspector/ActionTypes';
import { isRecording, startActivity, startDispatch } from '@/AppBuilder/QueryPanel/Performance/recorder';
import { recordEventAction } from '@/AppBuilder/QueryPanel/Performance/runtime';
import { eventSource, querySource } from '@/AppBuilder/_stores/utils/logSource';
import { currentActiveStep, stepRef, withActiveStep } from '@/AppBuilder/_stores/utils/trace';
import { planHandlerList } from '@/AppBuilder/_stores/utils/tracePlan';
import { actionStepLabel, eventTraceTrigger, runOnlyIfText } from '@/AppBuilder/_stores/utils/traceLabels';
import { sanitizeUrl } from '@/_helpers/sanitizeUrl';

const QUERY_ACTIONS = ['run-query', 'reset-query', 'abort-query'];

// The handlers an event runs, for deciding whether it gets a trace: the same choice onEvent makes below.
const handlersFor = (eventName, events = [], options = {}) => {
  if (eventName === 'onTrigger') return [];
  if (eventName === 'onTableActionButtonClicked')
    return (options.tableActionEvents ?? []).filter((event) => event?.event?.ref === options.action?.name);
  if (eventName === 'OnTableToggleCellChanged' || eventName === 'OnTableButtonColumnClicked')
    return options.tableColumnEvents ?? [];
  if (eventName === 'onNavigationItemClicked') return events.filter((event) => event?.event?.actionId);
  return events.filter((event) => event?.event?.eventId === eventName);
};

// To unsubscribe from the changes when no longer needed
// unsubscribe();

const initialState = {
  module: {
    canvas: {
      events: [],
      eventsUpdatedLoader: false,
      eventsCreatedLoader: false,
      actionsUpdatedLoader: false,
      eventToDeleteLoaderIndex: null,
    },
  },
};

export const useEvents = (moduleId = 'canvas') => {
  const events = useStore((state) => state.eventsSlice.module[moduleId]?.events || []);
  return events;
};

export const useEventActions = (moduleId = 'canvas') => {
  const createAppVersionEventHandlers = useStore((state) => state.eventsSlice.createAppVersionEventHandlers);
  const deleteAppVersionEventHandler = useStore((state) => state.eventsSlice.deleteAppVersionEventHandler);
  const updateAppVersionEventHandlers = useStore((state) => state.eventsSlice.updateAppVersionEventHandlers);
  const updateEventsField = useStore((state) => state.eventsSlice.updateEventsField);

  const memoizedCreateAppVersionEventHandlers = useCallback(
    (event) => createAppVersionEventHandlers(event, moduleId),
    [createAppVersionEventHandlers, moduleId]
  );

  const memoizedDeleteAppVersionEventHandler = useCallback(
    (eventId, index) => deleteAppVersionEventHandler(eventId, index, moduleId),
    [deleteAppVersionEventHandler, moduleId]
  );

  const memoizedUpdateAppVersionEventHandlers = useCallback(
    (events, updateType, param) => updateAppVersionEventHandlers(events, updateType, param, moduleId),
    [updateAppVersionEventHandlers, moduleId]
  );

  const memoizedUpdateEventsField = useCallback(
    (field, value, moduleId) => updateEventsField(field, value, moduleId),
    [updateEventsField]
  );

  return {
    createAppVersionEventHandlers: memoizedCreateAppVersionEventHandlers,
    deleteAppVersionEventHandler: memoizedDeleteAppVersionEventHandler,
    updateAppVersionEventHandlers: memoizedUpdateAppVersionEventHandlers,
    updateEventsField: memoizedUpdateEventsField,
  };
};

export const createEventsSlice = (set, get) => ({
  initializeEventsSlice: (moduleId) => {
    set(
      (state) => {
        state.eventsSlice.module[moduleId] = {
          ...initialState.module.canvas,
        };
      },
      false,
      'initializeEventsSlice'
    );
  },
  eventsSlice: {
    ...initialState,
    setEvents: (events, moduleId = 'canvas') => {
      set(
        (state) => {
          state.eventsSlice.module[moduleId].events = events;
        },
        false,
        'setEvents'
      );
    },
    fireEvent: (eventName, id, moduleId, customResolvables, options, sourceSubContainerIndex = null) => {
      const { eventsSlice, getCurrentMode, getEditorLoading } = get();
      const { handleEvent } = eventsSlice;
      // A write made just before firing this event — by this component or another one entirely
      // — may still be sitting in a pending batch; the event's actions could otherwise read a
      // stale value. Resolve every pending write that isn't part of an explicit mount-time
      // bracket (ListView/Form/page-switch) — never touches bracket-protected writes.
      get().flushImplicitBatchEntries();
      // A dialog the compare view opened in its read-only frame runs none of its own actions.
      if (isCompareMuted(id)) return;
      const events = get().eventsSlice.module[moduleId].events;
      const componentEvents = events.filter((event) => event.sourceId === id);
      const mode = getCurrentMode(moduleId);
      if (getEditorLoading(moduleId)) return;
      // callers that need to wait for the handlers (see RenderWidget's AWAITED_EVENTS) use the returned promise
      return handleEvent(
        eventName,
        componentEvents,
        { ...options, customVariables: { ...customResolvables }, sourceSubContainerIndex },
        moduleId,
        mode
      );
    },
    onComponentClickEvent(id, mode = 'edit', moduleId = 'canvas') {
      const { eventsSlice } = get();
      const {
        executeActionsForEventId,
        module: {
          [moduleId]: { events },
        },
      } = eventsSlice;
      const componentEvents = events.filter((event) => event.sourceId === id);
      executeActionsForEventId('onClick', componentEvents, mode, moduleId);
    },
    addEvent: (event, moduleId = 'canvas') =>
      set((state) => {
        const events = state.eventsSlice.module[moduleId].events;
        events.push(event);
      }),
    removeEvent: (eventId, moduleId = 'canvas') =>
      set((state) => {
        const events = state.eventsSlice.module[moduleId].events;
        events.splice(
          events.findIndex((event) => event.id === eventId),
          1
        );
      }),
    setEventToDeleteLoaderIndex: (index, moduleId = 'canvas') =>
      set(
        (state) => {
          state.eventsSlice.module[moduleId].eventToDeleteLoaderIndex = index;
        },
        false,
        'setEventToDeleteLoaderIndex'
      ),
    getModuleEvents: (moduleId = 'canvas') => get().eventsSlice.module[moduleId]?.events || [],
    updateEventsField: (field, value, moduleId = 'canvas') =>
      set(
        (state) => {
          state.eventsSlice.module[moduleId][field] = value;
        },
        false,
        `update-${field}`
      ),
    createAppVersionEventHandlers: async (event, moduleId) => {
      // get().actions.setIsSaving(true);
      // set({ eventsCreatedLoader: true });
      get().eventsSlice.updateEventsField('eventsCreatedLoader', true, moduleId);
      const appId = get().appStore.modules[moduleId].app.appId;
      const versionId = get().currentVersionId;
      try {
        const response = await get().trackAppSave(
          () => appVersionService.createAppVersionEventHandler(appId, versionId, event),
          moduleId
        );
        get().eventsSlice.updateEventsField('eventsCreatedLoader', false, moduleId);
        get().eventsSlice.addEvent(response, moduleId);
        return response;
      } catch (err) {
        get().eventsSlice.updateEventsField('eventsCreatedLoader', false, moduleId);
        toast.error(err?.error || 'An error occurred while creating the event handler');
        return null;
      }
    },
    bulkCreateAppVersionEventHandlers: async (events, moduleId) => {
      if (!events || events.length === 0) return [];

      get().eventsSlice.updateEventsField('eventsCreatedLoader', true, moduleId);
      const appId = get().appStore.modules[moduleId].app.appId;
      const versionId = get().currentVersionId;

      try {
        const response = await get().trackAppSave(
          () => appVersionService.bulkCreateAppVersionEventHandlers(appId, versionId, events),
          moduleId
        );
        get().eventsSlice.updateEventsField('eventsCreatedLoader', false, moduleId);

        // Add all created events to the store
        response.forEach((event) => {
          get().eventsSlice.addEvent(event, moduleId);
        });

        return response;
      } catch (err) {
        get().eventsSlice.updateEventsField('eventsCreatedLoader', false, moduleId);
        toast.error(err?.error || 'An error occurred while creating event handlers');
        return [];
      }
    },
    deleteAppVersionEventHandler: async (eventId, index, moduleId = 'canvas') => {
      const appId = get().appStore.modules[moduleId].app.appId;
      const versionId = get().currentVersionId;
      get().eventsSlice.updateEventsField('eventToDeleteLoaderIndex', index, moduleId);
      const response = await get().trackAppSave(
        () => appVersionService.deleteAppVersionEventHandler(appId, versionId, eventId),
        moduleId
      );
      get().eventsSlice.updateEventsField('eventToDeleteLoaderIndex', null, moduleId);
      if (response?.affected === 1) {
        get().eventsSlice.removeEvent(eventId, moduleId);
      }
    },
    updateAppVersionEventHandlers: async (events, updateType = 'update', param, moduleId = 'canvas') => {
      if (param === 'actionId') {
        get().eventsSlice.updateEventsField('actionsUpdatedLoader', true, moduleId);
      }
      if (param === 'eventId') {
        get().eventsSlice.updateEventsField('eventsUpdatedLoader', true, moduleId);
      }
      const componentNameIdMapping = get().modules['canvas'].componentNameIdMapping;
      const queryNameIdMapping = get().modules['canvas'].queryNameIdMapping;
      //! Revisit this
      const appId = get().appStore.modules[moduleId].app.appId;
      const versionId = get().currentVersionId;
      const newEvents = replaceQueryOptionsEntityReferencesWithIds(events, componentNameIdMapping, queryNameIdMapping);
      try {
        const response = await get().trackAppSave(
          () => appVersionService.saveAppVersionEventHandlers(appId, versionId, newEvents, updateType),
          moduleId
        );
        set((state) => {
          const eventsInState = state.eventsSlice.getModuleEvents(moduleId);
          const newEvents = eventsInState.map((event) => {
            const updatedEvent = response.find((r) => r.id === event.id);
            if (updatedEvent) {
              return updatedEvent;
            }
            return event;
          });

          // state.eventsSlice.setEvents(newEvents);
          state.eventsSlice.module[moduleId].events = newEvents;
        });
      } finally {
        // In `finally` so a failed save cannot leave the loaders spinning forever
        get().eventsSlice.updateEventsField('actionsUpdatedLoader', false, moduleId);
        get().eventsSlice.updateEventsField('eventsUpdatedLoader', false, moduleId);
      }
    },
    setTablePageIndex: (tableId, index, eventObj, moduleId = 'canvas') => {
      try {
        const { getExposedValueOfComponent } = get();
        if (typeof index !== 'number' && index !== undefined) {
          throw new Error('Invalid page index.');
        }
        const exposedValue = getExposedValueOfComponent(tableId, moduleId);
        if (!exposedValue) {
          throw new Error('No table is associated with this event.');
        }
        exposedValue.setPage(index);
        return Promise.resolve();
      } catch (error) {
        get().eventsSlice.logError('set_table_page_index', 'set-table-page-index', error, eventObj, {
          eventId: eventObj.eventType,
        });
      }
    },
    showModal: (modal, show, eventObj, moduleId = 'canvas') => {
      try {
        const { getExposedValueOfComponent } = get();
        const modalId = modal?.id ?? modal;
        if (_.isEmpty(modalId)) {
          throw new Error('No modal is associated with this event.');
        }
        const exposedValue = getExposedValueOfComponent(modalId, moduleId);
        show ? exposedValue.open() : exposedValue.close();

        return Promise.resolve();
      } catch (error) {
        get().eventsSlice.logError(
          show ? 'show_modal' : 'close_modal',
          show ? 'show-modal' : 'close_modal',
          error,
          eventObj,
          {
            eventId: eventObj.eventType,
          }
        );
      }
    },
    handleEvent: (eventName, events, options, moduleId = 'canvas', mode = 'edit') => {
      const latestEvents = get().eventsSlice.getModuleEvents(moduleId);
      const filteredEvents = latestEvents.filter((event) => {
        const foundEvent = events.find((e) => e.id === event.id);
        return foundEvent;
      });
      try {
        return get().eventsSlice.onEvent(eventName, filteredEvents, options, mode, moduleId);
      } catch (error) {
        console.error(error);
      }
    },
    /**
     * The trace an event's actions go in (utils/trace.ts): the one passed along (a query's On success, a page load), the
     * step running now (an action that set a value, firing that component's event), or a new one. None when the event
     * has no handlers, or in a viewer.
     */
    traceForEvent: (eventName, events = [], options = {}, moduleId = 'canvas') => {
      if (options?.trace !== undefined) return options.trace;
      // A viewer makes no traces: skip the work of naming one on every event.
      if (!get().debugger?.tracesOn?.(moduleId)) return null;
      const handlers = handlersFor(eventName, events, options);
      if (!handlers.length) return null;
      const trigger = eventTraceTrigger(get(), eventName, handlers[0]?.event ? handlers[0] : undefined, moduleId);
      const parent = currentActiveStep();
      if (parent) return { traceId: parent.traceId, parentStepId: parent.stepId, via: trigger?.title };
      return trigger ? (get().debugger?.startTrace(trigger, moduleId) ?? null) : null;
    },
    onEvent: async (eventName, events, options = {}, mode = 'edit', moduleId = 'canvas') => {
      const executeActionsForEventId = (eventId, eventList, eventMode, variables, eventModuleId, subContainerIndex) =>
        get().eventsSlice.executeActionsForEventId(
          eventId,
          eventList,
          eventMode,
          variables,
          eventModuleId,
          subContainerIndex ?? null,
          trace,
          options?.profileParent
        );
      const customVariables = options?.customVariables ?? {};
      const sourceSubContainerIndex = options?.sourceSubContainerIndex ?? null;
      const { setExposedValue } = get();
      const trace = get().eventsSlice.traceForEvent(eventName, events, options, moduleId);
      const release = trace ? get().debugger.holdTrace(trace) : () => {};
      try {
        return await get().eventsSlice.runEvent(
          eventName,
          events,
          options,
          mode,
          moduleId,
          { executeActionsForEventId, customVariables, sourceSubContainerIndex, setExposedValue },
          trace
        );
      } finally {
        release();
      }
    },
    runEvent: async (
      eventName,
      events,
      options,
      mode,
      moduleId,
      { executeActionsForEventId, customVariables, sourceSubContainerIndex, setExposedValue },
      trace
    ) => {
      // Custom component (LibraryComponent) events carry AUTHOR-DEFINED names — they can't
      // be enumerated in the static name checks below. Scoped opt-in: only the
      // LibraryComponent runner sets this flag; executeActionsForEventId already limits
      // execution to handlers stored for that exact component + eventId, so arbitrary
      // names are safe here. Return: prevents double-execution for names that ALSO
      // appear in the standard list.
      if (options?.isCustomComponentEvent) {
        return executeActionsForEventId(eventName, events, mode, customVariables, moduleId, sourceSubContainerIndex);
      }

      if (eventName === 'onPageLoad') {
        // for onPageLoad events, we need to execute the actions after the page is loaded
        executeActionsForEventId('onPageLoad', events, mode, customVariables, moduleId);
      }
      if (eventName === 'onTrigger') {
        const { queryPanel, dataQuery } = get();
        const queries = dataQuery.queries.modules[moduleId] ?? dataQuery.queries.modules.canvas;
        const { runQuery } = queryPanel;
        const { queryName, parameters } = options;
        const queryId = queries.filter((query) => query.name === queryName && isQueryRunnable(query))?.[0]?.id;
        if (!queryId) return;
        // Return the query result promise so it can be passed back to the custom component iframe
        return runQuery(
          queryId,
          queryName,
          true,
          mode,
          parameters,
          undefined,
          undefined,
          false,
          false,
          moduleId,
          undefined,
          isRecording() ? { profile: { trigger: 'On trigger' } } : undefined
        );
      }
      if (eventName === 'onTableActionButtonClicked') {
        const { action, tableActionEvents } = options;
        const executeableActions = tableActionEvents.filter((event) => event?.event?.ref === action?.name);

        if (action && executeableActions) {
          for (const event of executeableActions) {
            if (event?.event?.actionId) {
              await get().eventsSlice.executeAction(event.event, mode, customVariables, moduleId, null, trace);
            }
          }
        } else {
          console.log('No action is associated with this event');
        }
      }

      if (eventName === 'OnTableToggleCellChanged') {
        const { column, tableColumnEvents } = options;

        if (column && tableColumnEvents) {
          for (const event of tableColumnEvents) {
            if (event?.event?.actionId) {
              await get().eventsSlice.executeAction(event.event, mode, customVariables, moduleId, null, trace);
            }
          }
        } else {
          console.log('No action is associated with this event');
        }
      }

      if (eventName === 'OnTableButtonColumnClicked') {
        const { column, tableColumnEvents } = options;

        if (column && tableColumnEvents) {
          for (const event of tableColumnEvents) {
            if (event?.event?.actionId) {
              await get().eventsSlice.executeAction(event.event, mode, customVariables, moduleId, null, trace);
            }
          }
        } else {
          console.log('No action is associated with this event');
        }
      }

      // Precedence -> (item's event > component's event)
      if (eventName === 'onNavigationItemClicked') {
        const { itemId } = options;
        const byIndex = (a, b) => (a?.index ?? 0) - (b?.index ?? 0);
        const itemEvents = events.filter((e) => e?.event?.ref === itemId).sort(byIndex);
        const componentEvents = events.filter((e) => !e?.event?.ref).sort(byIndex);
        for (const event of [...itemEvents, ...componentEvents]) {
          if (event?.event?.actionId && !event?.event?.disabled) {
            await get().eventsSlice.executeAction(event, mode, customVariables, moduleId, null, trace);
          }
        }
      }

      if (eventName === 'onCalendarEventSelect') {
        const { id, calendarEvent } = options;
        setExposedValue(id, 'selectedEvent', calendarEvent);
        executeActionsForEventId('onCalendarEventSelect', events, mode, customVariables, moduleId);
      }

      if (eventName === 'onCalendarSlotSelect') {
        const { id, selectedSlots } = options;
        setExposedValue(id, 'selectedSlots', selectedSlots);
        executeActionsForEventId('onCalendarSlotSelect', events, mode, customVariables, moduleId);
      }

      if (
        [
          'onDetect',
          'onCheck',
          'onUnCheck',
          'onBoundsChange',
          'onCreateMarker',
          'onMarkerClick',
          'onPolygonClick',
          'onPageChanged',
          'onNextPageClicked',
          'onPreviousPageClicked',
          'onSearch',
          'onChange',
          'onEnterPressed',
          'onSelectionChange',
          'onSelect',
          'onClick',
          'onDoubleClick',
          'onHover',
          'onFileSelected',
          'onFileLoaded',
          'onFileDeselected',
          'onStart',
          'onResume',
          'onReset',
          'onPause',
          'onCountDownFinish',
          'onCalendarNavigate',
          'onCalendarViewChange',
          'onSearchTextChanged',
          'onPageChange',
          'onAddCardClick',
          'onCardAdded',
          'onCardRemoved',
          'onCardMoved',
          'onCardSelected',
          'onCardUpdated',
          'onUpdate',
          'onTabSwitch',
          'onFocus',
          'onBlur',
          'onTagAdded',
          'onTagDeleted',
          'onOpen',
          'onClose',
          'onRowClicked',
          'onRecordClicked',
          'onCancelChanges',
          'onSort',
          'onHeaderClick',
          'onCellValueChanged',
          'onFilterChanged',
          'onRowHovered',
          'onSubmit',
          'onInvalid',
          'onAddNewRowCancelled',
          'onTableDataDownload',
          'onMessageSent',
          'onClearHistory',
          'onTableDataDownload',
          'onRecordingStart',
          'onRecordingSave',
          'onImageSave',
          'onExpand',
          'onCollapse',
          'onFieldClick',
          'onSaveKeyValuePairChanges',
          'onFieldValueChanged',
          'onCancelKeyValuePairChanges',
          'onRefresh',
        ].includes(eventName)
      ) {
        executeActionsForEventId(eventName, events, mode, customVariables, moduleId, sourceSubContainerIndex);
      }
      if (eventName === 'onBulkUpdate') {
        await executeActionsForEventId(eventName, events, mode, customVariables, moduleId);
      }
      // The add-new-row form waits for this one, to show "Adding row…" until the app's handlers are done.
      if (eventName === 'onNewRowsAdded') {
        await executeActionsForEventId(eventName, events, mode, customVariables, moduleId, sourceSubContainerIndex);
      }

      if (['onDataQuerySuccess', 'onDataQueryFailure'].includes(eventName)) {
        if (!events || !Array.isArray(events) || events.length === 0) return;
        await executeActionsForEventId(eventName, events, mode, customVariables, moduleId);
      }
    },
    executeActionsForEventId: async (
      eventId,
      events = [],
      mode,
      customVariables,
      moduleId = 'canvas',
      sourceSubContainerIndex = null,
      trace = null,
      profileParent
    ) => {
      if (!events || !Array.isArray(events) || events.length === 0) return;
      const matching = events?.filter((event) => event?.event.eventId === eventId)?.sort((a, b) => a.index - b.index);

      const dispatch = matching.length ? startDispatch(profileParent) : null;
      if (!trace) {
        for (const event of matching.filter((event) => !event?.event?.disabled)) {
          await get().eventsSlice.executeAction(
            event,
            mode,
            customVariables,
            moduleId,
            sourceSubContainerIndex,
            null,
            dispatch
          );
        }
        return;
      }

      // Traced: turned-off actions are listed as skipped, and a step that runs after an earlier one failed or still
      // waits for a confirmation says so.
      const release = get().debugger.holdTrace(trace);
      get().debugger.planTraceSteps(trace, planHandlerList(get(), matching, moduleId, trace.via));
      try {
        const earlier = [];
        for (const event of matching) {
          const step = get().eventsSlice.beginActionStep(trace, event, moduleId, earlier);
          if (event?.event?.disabled) continue;
          await get().eventsSlice.executeAction(
            event,
            mode,
            customVariables,
            moduleId,
            sourceSubContainerIndex,
            step,
            dispatch
          );
          if (step) earlier.push(step);
        }
      } finally {
        release();
      }
    },
    /**
     * Adds an event action's step to a trace. `earlier` are the steps before it in the same handler list: the first
     * that failed running a query, or still waits for the user to confirm one, puts a warning on this step.
     */
    beginActionStep: (trace, eventObj, moduleId = 'canvas', earlier = []) => {
      if (!trace) return null;
      const { event: rawEvent = eventObj } = eventObj ?? {};
      const event = normalizeEventAction(rawEvent) ?? {};
      const step = {
        kind: QUERY_ACTIONS.includes(event.actionId) ? 'query' : 'action',
        label: actionStepLabel(get(), event, moduleId),
        source: eventSource(eventObj),
        query: QUERY_ACTIONS.includes(event.actionId) && event.queryId ? querySource(event.queryId) : undefined,
      };
      if (event.disabled)
        return get().debugger.beginTraceStep(trace, { ...step, status: 'skipped', reason: 'Turned off' });
      const { getTraceStep } = get().debugger;
      const before = earlier.map((ctx) => getTraceStep(ctx)).filter(Boolean);
      const failed = before.find((item) => item.status === 'failed' && item.query);
      const waiting = before.find((item) => item.status === 'waiting' && item.query);
      const blocker = failed ?? waiting;
      const queryName = blocker && get().eventsSlice.traceQueryName(blocker.query, moduleId);
      const warning = blocker && {
        kind: failed ? 'ranAfterFailure' : 'ranBeforeConfirm',
        stepId: blocker.id,
        ...(queryName ? { queryName } : {}),
      };
      return get().debugger.beginTraceStep(trace, { ...step, warning: warning || undefined });
    },
    traceQueryName: (source, moduleId = 'canvas') =>
      get().dataQuery.queries.modules?.[moduleId]?.find((query) => query.id === source?.queryId)?.name,
    logError(errorType, errorKind, error, eventObj = '', options = {}, logLevel = 'error', page) {
      const { event = eventObj } = eventObj;
      // An action that failed while its step runs: the step failed, with the error's message.
      const activeStep = currentActiveStep();
      if (activeStep && logLevel === 'error' && errorType !== 'Custom Log') {
        get().debugger.updateTraceStep(activeStep, { status: 'failed', reason: error?.message || 'Failed' });
      }
      const pages = get().modules.canvas.pages;
      const currentPageId = get().getCurrentPageId('canvas');
      const currentPage = page ? page : pages.find((page) => page.id === currentPageId);
      const componentIdMapping = get().modules['canvas'].componentNameIdMapping;
      const componentName = Object.keys(componentIdMapping).find(
        (key) => componentIdMapping[key] === eventObj?.sourceId
      );
      const componentId = eventObj?.sourceId;

      const getSource = () => {
        if (eventObj.eventType) {
          return eventObj.eventType === 'data_query' ? 'query' : eventObj.eventType;
        }

        const sourceMap = {
          onDataQueryFailure: 'query',
          onDataQuerySuccess: 'query',
          onPageLoad: 'page',
        };

        return sourceMap[event.eventId] || 'component';
      };

      const getQueryName = () => {
        const queries = get().dataQuery.queries.modules.canvas;
        return queries.find((query) => query.id === eventObj?.sourceId || '')?.name || '';
      };

      const constructErrorHeader = () => {
        const source = getSource();
        const pageName = currentPage.name;

        const headerMap = {
          component: `[Page ${pageName}] [Component ${componentName}] [Event ${event?.eventId}] [Action ${event.actionId}]`,
          page: `[Page ${pageName}] ${event.eventId ? `[Event ${event.eventId}]` : ''} ${
            event.actionId ? `[Action ${event.actionId}]` : ''
          }`,
          query: `[Query ${getQueryName()}] [Event ${event.eventId}] [Action ${event.actionId}]`,
          customLog: `${event.key}`,
        };

        return headerMap[source] || '';
      };

      const constructErrorTarget = () => {
        const source = getSource();

        const errorTargetMap = {
          page: 'Event Errors with page',
          component: 'Component Event',
          query: 'Event Errors with query',
          customLog: 'Queries',
        };

        return errorTargetMap[source];
      };
      useStore.getState().debugger.log({
        logLevel: logLevel ? logLevel : 'error',
        type: errorType ? errorType : 'event',
        kind: errorKind,
        key: constructErrorHeader(),
        error: {
          message: error.message,
          description: JSON.stringify(error.message, null, 2),
          ...(event.component === 'component' && componentId && { componentId: componentId }),
        },
        description: event?.description,
        errorTarget: constructErrorTarget(),
        // A RunJS custom log brings its query and line; a stored handler is named by its row id.
        source: eventObj?.source ?? eventSource(eventObj),
        options: options,
        strace: 'app_level',
        timestamp: moment().toISOString(),
        // Made by the step that is running: the trace and this entry link to each other.
        ...(activeStep && { traceStep: stepRef(activeStep) }),
      });
    },
    /**
     * Runs an event action. `trace` is where its step goes: a step already begun (executeActionsForEventId), or a trace
     * or a place in one to add the step to.
     */
    executeAction: (
      eventObj,
      mode,
      customVariables = {},
      moduleId = 'canvas',
      sourceSubContainerIndex = null,
      trace,
      dispatch
    ) => {
      const step = trace && !trace.stepId ? get().eventsSlice.beginActionStep(trace, eventObj, moduleId) : trace;
      return get().eventsSlice.runAction(
        eventObj,
        mode,
        customVariables,
        moduleId,
        sourceSubContainerIndex,
        step ?? null,
        dispatch
      );
    },
    runAction: debounce(
      (
        eventObj,
        mode,
        customVariables = {},
        moduleId = 'canvas',
        sourceSubContainerIndex = null,
        traceStep = null,
        dispatch
      ) => {
        const { event: rawEvent = eventObj } = eventObj;
        const event = normalizeEventAction(rawEvent);
        const { getExposedValueOfComponent, getResolvedValue } = get();

        if (event?.disabled) {
          if (traceStep) get().debugger.settleTraceStep(traceStep, { status: 'skipped', reason: 'Turned off' });
          return false;
        }

        if (event?.runOnlyIf) {
          const shouldRun = getResolvedValue(event.runOnlyIf, customVariables, moduleId);
          if (traceStep) {
            // Saved conditions refer to components and queries by id: name them, as the Event Manager does.
            const condition = get().replaceIdsWithName?.(event.runOnlyIf, moduleId) ?? event.runOnlyIf;
            const text = runOnlyIfText(condition, shouldRun);
            if (shouldRun) get().debugger.updateTraceStep(traceStep, { condition: text });
            else get().debugger.settleTraceStep(traceStep, { status: 'skipped', reason: text });
          }
          if (!shouldRun) return false;
        }

        if (!event) return;
        const run = (profile) => {
          switch (event.actionId) {
            case 'show-alert': {
              let message = getResolvedValue(event.message, customVariables, moduleId);
              if (typeof message === 'object') message = JSON.stringify(message);
              if (Number.isNaN(message)) message = '';

              switch (event.alertType) {
                case 'success':
                case 'error':
                  toast[event.alertType](message);
                  break;
                case 'info':
                  toast(message);
                  break;
                case 'warning':
                  toast(message, {
                    icon: '⚠️',
                  });
                  break;
              }
              return Promise.resolve();
            }
            case 'log-info': {
              get().eventsSlice.logError(
                'Custom Log',
                'Custom-log',
                '',
                eventObj,
                {
                  eventId: event.eventId,
                },
                'success'
              );
              break;
            }
            case 'log': {
              get().eventsSlice.logError(
                'Custom Log',
                'Custom-log',
                '',
                eventObj,
                {
                  eventId: event.eventId,
                },
                'success'
              );
              break;
            }
            case 'log-error': {
              get().eventsSlice.logError('Custom Log', 'Custom-log', '', eventObj, {
                eventId: event.eventId,
              });
              break;
            }
            case 'run-query': {
              try {
                const { queryId, queryName, component, eventId, callbackFns, refreshCache } = event;
                const params = event['parameters'];
                if (!queryId && !queryName) {
                  throw new Error('No query selected');
                }
                // Check and replace the module input dummy queries with the linked query id
                /* Logic starts here */
                const moduleInputDummyQueries = get()?.getModuleInputDummyQueries?.() || {};
                let updatedQueryId = queryId,
                  updatedQueryName = queryName,
                  updatedModuleId = moduleId;
                if (moduleInputDummyQueries[queryId]) {
                  updatedQueryId =
                    get().resolvedStore.modules[moduleId].exposedValues.input[moduleInputDummyQueries[queryId]]?.id;
                  updatedModuleId = 'canvas'; // Updating the moduleId to canvas as the query is a module input query which will be present on canvas
                }
                /* Logic ends here */

                if (!updatedQueryId) {
                  throw new Error('No query selected');
                }
                const resolvedParams = {};
                if (params) {
                  Object.keys(params).map(
                    (param) => (resolvedParams[param] = getResolvedValue(params[param], customVariables, moduleId))
                  );
                }
                // !Todo tackle confirm query part once done
                return get().queryPanel.runQuery(
                  updatedQueryId,
                  updatedQueryName,
                  undefined,
                  undefined,
                  resolvedParams,
                  component,
                  eventId,
                  false,
                  false,
                  updatedModuleId,
                  callbackFns,
                  refreshCache === true || traceStep || profile
                    ? {
                        ...(refreshCache === true ? { refreshCache: true } : {}),
                        ...(traceStep ? { trace: traceStep } : {}),
                        ...(profile ? { profile } : {}),
                      }
                    : undefined
                );
              } catch (error) {
                // No query reached the execution hook (e.g. a deleted query).
                if (profile)
                  startActivity({ kind: 'event', name: 'Run query', actionId: 'run-query', moduleId, ...profile })(
                    'error'
                  );
                get().eventsSlice.logError('run_query', 'run-query', error, eventObj, {
                  eventId: event.eventId,
                });
                return Promise.reject(error);
              }
            }
            case 'reset-query': {
              const { queryId } = event;
              return get().queryPanel.resetQuery(queryId, moduleId);
            }
            case 'abort-query': {
              const { queryId } = event;
              return get().queryPanel.abortQuery(queryId, moduleId);
            }
            case 'logout': {
              return logoutAction();
            }
            case 'open-webpage': {
              //! if resolvecode default value should be the value itself not empty string ... Ask KAVIN
              const resolvedValue = getResolvedValue(event.url, customVariables, moduleId);
              // const url = resolveReferences(event.url, undefined, customVariables);
              if (strictMode.strictUrlAllowed && !strictMode.strictUrlAllowed(resolvedValue)) return Promise.resolve();
              // Block javascript:/data: — the strictUrlAllowed guard above only runs for Code-mode apps.
              const safeUrl = sanitizeUrl(resolvedValue);
              if (!safeUrl) return Promise.resolve();
              window.open(safeUrl, event?.windowTarget === 'currentTab' ? '_self' : '_blank');
              return Promise.resolve();
            }
            case 'go-to-app': {
              try {
                let slug;

                if (event.source === 'app-action') {
                  // RunJS app action go-to-app still send a slug directly for backward compatibility.
                  if (!event.slug) {
                    throw new Error('No application slug provided');
                  }

                  slug = getResolvedValue(event.slug, customVariables, moduleId);
                } else {
                  // Builder-configured go-to-app events resolve the target via correlationId.
                  if (!event.correlationId) {
                    throw new Error('No application selected');
                  }

                  const linkedApps = get().appStore.modules[moduleId]?.linkedApps;
                  const appSlug = linkedApps?.[event.correlationId]?.slug;

                  // Editor: throw → routed to debugger via logError below.
                  // Viewer: skip validation and attempt the redirect so the existing 404 / "not found" handling kicks in.
                  if (mode !== 'view') {
                    const { isValid, errorMessage } = isLinkedAppValid(event.correlationId, linkedApps);
                    if (!isValid) {
                      throw new Error(errorMessage);
                    }
                  }

                  slug = getResolvedValue(appSlug, customVariables, moduleId);
                }

                const queryParams = event.queryParams?.reduce(
                  (result, queryParam) => ({
                    ...result,
                    ...{
                      [getResolvedValue(queryParam[0], customVariables, moduleId)]: getResolvedValue(
                        queryParam[1],
                        customVariables,
                        moduleId
                      ),
                    },
                  }),
                  {}
                );
                let url = `/applications/${slug}`;

                if (queryParams) {
                  const queryPart = serializeNestedObjectToQueryParams(queryParams);

                  if (queryPart.length > 0) url = url + `?${queryPart}`;
                }

                const path = getSubpath();
                if (path) url = path + url;

                if (mode === 'view') {
                  window.open(url, '_self');
                } else {
                  if (confirm('The app will be opened in a new tab as the action is triggered from the editor.')) {
                    // eslint-disable-next-line no-undef
                    window.open(urlJoin(getHostURL(), url));
                  }
                }
                return Promise.resolve();
              } catch (error) {
                get().eventsSlice.logError('go_to_app', 'go-to-app', error, eventObj, { eventId: event.eventId });
                return Promise.reject();
              }
            }

            case 'show-modal':
              return get().eventsSlice.showModal(event.modal, true, eventObj, moduleId);

            case 'close-modal':
              return get().eventsSlice.showModal(event.modal, false, eventObj, moduleId);
            case 'copy-to-clipboard': {
              const contentToCopy = getResolvedValue(event.contentToCopy, customVariables, moduleId);
              copyToClipboard(contentToCopy);

              return Promise.resolve();
            }
            case 'set-localstorage-value': {
              const key = getResolvedValue(event.key, customVariables, moduleId);
              const value = getResolvedValue(event.value, customVariables, moduleId);
              if (strictMode.isStrict?.()) return Promise.resolve();
              localStorage.setItem(key, value);

              return Promise.resolve();
            }
            case 'generate-file': {
              // const fileType = event.fileType;
              const data = getResolvedValue(event.data, customVariables, moduleId) || [];
              const fileName = getResolvedValue(event.fileName, customVariables, moduleId) || 'data.txt';
              const fileType = getResolvedValue(event.fileType, customVariables, moduleId) || 'csv';
              const fileData = {
                csv: generateCSV,
                plaintext: (plaintext) => plaintext,
                pdf: (pdfData) => pdfData,
              }[fileType](data);
              return generateFile(fileName, fileData, fileType);
            }

            case 'set-table-page': {
              get().eventsSlice.setTablePageIndex(
                event.table,
                getResolvedValue(event.pageIndex, undefined, moduleId),
                eventObj,
                moduleId
              );
              break;
            }

            case 'set-custom-variable': {
              const { setVariable } = get();
              const key = getResolvedValue(event.key, customVariables, moduleId);
              const value = getResolvedValue(event.value, customVariables, moduleId);

              setVariable(key, value, moduleId);
              return Promise.resolve();
              // customAppVariables[key] = value;
              // const resp = useCurrentStateStore.getState().actions.setCurrentState({
              //   variables: customAppVariables,
              // });

              // return useStore.getState().setVariable(key, value);
              // console.log("useStore.getState->", useStore.getState());

              // useResolveStore.getState().actions.addAppSuggestions({
              //   variables: customAppVariables,
              // });

              // useResolveStore.getState().actions.resetHintsByKey(`variables.${key}`);

              // return resp;
            }

            // case 'set-custom-variables': {
            //   const { setVariables } = get();
            //   const variables = getResolvedValue(event.variables, customVariables, moduleId);

            //   if (variables && typeof variables === 'object' && !Array.isArray(variables)) {
            //     setVariables(variables, moduleId);
            //   }

            //   return Promise.resolve();
            // }

            case 'get-custom-variable': {
              const { getVariable } = get();
              const key = getResolvedValue(event.key, customVariables, moduleId);
              return getVariable(key, moduleId);
            }

            case 'unset-all-custom-variables': {
              const { unsetAllVariables } = get();
              unsetAllVariables(moduleId);
              return Promise.resolve();
            }

            case 'unset-custom-variable': {
              const { unsetVariable } = get();
              const key = getResolvedValue(event.key, customVariables, moduleId);
              unsetVariable(key, moduleId);
              return Promise.resolve();
              // const customAppVariables = { ...getCurrentState().variables };
              // delete customAppVariables[key];
              // useResolveStore.getState().actions.removeAppSuggestions([`variables.${key}`]);
              // useResolveStore
              //   .getState()
              //   .actions.updateResolvedRefsOfHints([{ hint: 'variables', newRef: customAppVariables }]);

              // return useCurrentStateStore.getState().actions.setCurrentState({
              //   variables: customAppVariables,
              // });
              // return useStore.getState().unsetVariable(key);
            }

            case 'set-page-variable': {
              const { setPageVariable } = get();
              const key = getResolvedValue(event.key, customVariables, moduleId);
              const value = getResolvedValue(event.value, customVariables, moduleId);
              setPageVariable(key, value, moduleId);
              return Promise.resolve();
              // const customPageVariables = {
              //   ...getCurrentState().page.variables,
              //   [key]: value,
              // };

              // useResolveStore.getState().actions.addAppSuggestions({
              //   page: {
              //     ...getCurrentState().page,
              //     variables: customPageVariables,
              //   },
              // });

              // const resp = useCurrentStateStore.getState().actions.setCurrentState({
              //   page: {
              //     ...getCurrentState().page,
              //     variables: customPageVariables,
              //   },
              // });

              // useResolveStore.getState().actions.resetHintsByKey(`page.variables.${key}`);

              // const resp = useStore.getState().setPageVariable(key, value);

              // return resp;
            }

            case 'get-page-variable': {
              const { getPageVariable } = get();
              const key = getResolvedValue(event.key, customVariables, moduleId);
              return getPageVariable(key, moduleId);
            }

            case 'unset-all-page-variables': {
              const { unsetAllPageVariables } = get();
              unsetAllPageVariables(moduleId);
              return Promise.resolve();
            }

            case 'unset-page-variable': {
              const { unsetPageVariable } = get();
              const key = getResolvedValue(event.key, customVariables, moduleId);
              unsetPageVariable(key, moduleId);
              return Promise.resolve();

              // useStore.getState().unsetPageVariable(key);
              // const customPageVariables = _.omit(getCurrentState().page.variables, key);

              // useResolveStore.getState().actions.removeAppSuggestions([`page.variables.${key}`]);

              // const pageRef = {
              //   page: {
              //     ...getCurrentState().page,
              //     variables: customPageVariables,
              //   },
              // };

              // const toUpdateRefs = [
              //   { hint: 'page', newRef: pageRef },
              //   { hint: 'page.variables', newRef: customPageVariables },
              // ];

              // useResolveStore.getState().actions.updateResolvedRefsOfHints(toUpdateRefs);

              // return useCurrentStateStore.getState().actions.setCurrentState({
              //   page: {
              //     ...getCurrentState().page,
              //     variables: customPageVariables,
              //   },
              // });
              // return;
            }
            case 'control-component': {
              try {
                const { getComponentDefinition } = get();
                // let component = Object.values(getCurrentState()?.components ?? {}).filter(
                //   (component) => component.id === event.componentId
                // )[0];
                if (!event.componentSpecificActionHandle) {
                  throw new Error('No component-specific action handle provided.');
                }
                const componentDefinition = getComponentDefinition(event.componentId, moduleId);
                const componentName = componentDefinition?.component?.name;
                const parent = componentDefinition?.component?.parent;
                const parentDefinition = getComponentDefinition(parent, moduleId);
                const parentType = parentDefinition?.component?.component;
                const readComponent = () =>
                  parentType === 'Form' && componentName
                    ? getExposedValueOfComponent(parent, moduleId)?.children?.[componentName]
                    : getExposedValueOfComponent(event.componentId, moduleId, sourceSubContainerIndex);
                const component = readComponent();
                const handle = event.componentSpecificActionHandle;

                // A pack (or custom) component exposes its actions once its manifest is read, after the page's first
                // render: an On page load action on it found none and did nothing (QA item 33). It waits for the
                // action while the widget is still loading (sdkActionReadiness); a native component's actions are
                // there from its first render, as before.
                if (
                  event.componentId &&
                  isSdkComponentType(componentDefinition?.component?.component) &&
                  typeof component?.[handle] !== 'function'
                ) {
                  const args = event.componentSpecificActionParams.map((param) =>
                    getResolvedValue(param.value, customVariables, moduleId)
                  );
                  const mounted = !!getSdkActionReadiness(moduleId, event.componentId);
                  const run = awaitSdkAction({
                    moduleId,
                    componentId: event.componentId,
                    handle,
                    read: () => readComponent()?.[handle],
                    subscribeStore: useStore.subscribe,
                  }).then((action) => action?.(...args));
                  // A widget not mounted yet may never be (hidden in this layout, in a tab not opened): the event's
                  // next actions go on without it, and the action still runs should it mount and load in time.
                  if (mounted) return run;
                  run.catch((error) =>
                    get().eventsSlice.logError('control_component', 'control-component', error, eventObj, {
                      eventId: event.eventId,
                    })
                  );
                  return Promise.resolve();
                }

                if (!event.componentId || !Object.keys(component).length) {
                  throw new Error('No component ID provided for control-component action.');
                }
                const action = component?.[handle];
                // let action = '';
                // let actionArguments = '';
                // check if component id not found then try to find if its available as child widget else continue
                //  with normal flow finding action
                // if (component == undefined) {
                //   component = _ref.appDefinition.pages[getCurrentState()?.page?.id].components[event.componentId].component;
                //   const parent = Object.values(getCurrentState()?.components ?? {}).find(
                //     (item) => item.id === component.parent
                //   );
                //   const child = Object.values(parent?.children).find((item) => item.id === event.componentId);
                //   if (child) {
                //     action = child[event.componentSpecificActionHandle];
                //   }
                // } else {
                //   //normal component outside a container ex : form
                //   action = component?.[event.componentSpecificActionHandle];
                // }
                // actionArguments = _.map(event.componentSpecificActionParams, (param) => ({
                //   ...param,
                //   value: resolveReferences(param.value, undefined, customVariables),
                // }));
                // console.log('actionArguments', event.componentSpecificActionParams);
                const actionArguments = event.componentSpecificActionParams.map((param) => {
                  const value = getResolvedValue(param.value, customVariables, moduleId);
                  return {
                    ...param,
                    value: value,
                  };
                });

                const actionPromise = action && action(...actionArguments.map((argument) => argument.value));
                return actionPromise ?? Promise.resolve();
              } catch (error) {
                get().eventsSlice.logError('control_component', 'control-component', error, eventObj, {
                  eventId: event.eventId,
                });
                return Promise.reject(error);
              }
            }
            case 'scroll-component-into-view': {
              try {
                const componentId = event.componentId;
                if (!componentId) {
                  throw new Error('No component selected for scroll-component-into-view action.');
                }
                const element = document.getElementById(componentId);
                if (!element) {
                  throw new Error('Component element not found in DOM.');
                }
                const behavior = event?.scrollBehavior || 'smooth';
                const block = event?.scrollBlock || 'nearest';
                element.scrollIntoView({ behavior, block });
                return Promise.resolve();
              } catch (error) {
                get().eventsSlice.logError('scroll_to_component', 'scroll-component-into-view', error, eventObj, {
                  eventId: event.eventId,
                });
                return Promise.reject(error);
              }
            }
            case 'toggle-app-mode': {
              const {
                updateIsTJDarkMode,
                globalSettings: { appMode },
              } = get();
              if (appMode !== 'auto') return;
              const value = event.appMode === 'dark' ? true : false;
              localStorage.setItem('darkMode', `${value}`);
              updateIsTJDarkMode(value);
              return Promise.resolve();
            }
            case 'switch-page': {
              try {
                let { pageId } = event;
                const { pageHandle } = event;

                // Resolve pageHandle → pageId if pageId not provided
                if (!pageId && pageHandle) {
                  const pages = get().modules[moduleId].pages;
                  pageId = pages.find((p) => p.handle === pageHandle.toLowerCase())?.id;
                  if (!pageId) {
                    throw new Error(`Invalid page handle: "${pageHandle}"`);
                  }
                }

                if (!pageId) {
                  throw new Error('Either pageId or pageHandle must be provided');
                }
                const { switchPage } = get();
                const page = get().modules[moduleId].pages.find((page) => page.id === pageId);
                const queryParams = event.queryParams || [];
                if (page.restricted && mode !== 'edit') {
                  toast.error('Access to this page is restricted. Contact admin to know more.');
                } else if (!page.disabled) {
                  const resolvedQueryParams = [];
                  queryParams.forEach((param) => {
                    resolvedQueryParams.push([
                      getResolvedValue(param[0], customVariables, moduleId),
                      getResolvedValue(param[1], customVariables, moduleId),
                    ]);
                  });
                  const currentUrlParams = new URLSearchParams(window.location.search);
                  currentUrlParams.forEach((value, key) => {
                    // snapshot: a stored snapshot is being rendered; switching page must keep it.
                    if (key === 'version' || key === 'env' || key === 'snapshot') {
                      // if version or env is in current url query param but not in resolved params then add it to resolvedQueryParams
                      const exists = resolvedQueryParams.some(([resolvedKey]) => resolvedKey === key);
                      if (!exists) {
                        resolvedQueryParams.unshift([key, value]);
                      }
                    }
                  });
                  switchPage(page.id, page.handle, resolvedQueryParams, moduleId);
                } else {
                  toast.error('Page is disabled');
                  //!TODO push to debugger
                  get().debugger.log({
                    logLevel: 'error',
                    type: 'navToDisablePage',
                    kind: 'page',
                    message: `Attempt to switch to disabled page ${page.name} blocked.`,
                    error: 'Page is disabled',
                  });
                }

                return Promise.resolve();
              } catch (error) {
                get().eventsSlice.logError('switch_page', 'switch-page', error, eventObj, {
                  eventId: event.eventId,
                });
              }
            }
          }
        };
        return recordEventAction(get, moduleId, eventObj, dispatch, run);
      },
      {
        // The action's step: it is the step running while the action runs (logError and the events the action fires
        // read it), and it ends from what the action returned.
        around: (args, run) => {
          const [eventObj, , , , , traceStep] = args;
          if (!traceStep) return run();
          const { updateTraceStep, getTraceStep } = get().debugger;
          const delayed = traceStep && getTraceStep(traceStep);
          if (delayed?.status === 'delayed') {
            updateTraceStep(traceStep, {
              status: 'running',
              reason: `Ran ${delayed.delayedMs} ms later (debounce), after the steps below it`,
            });
          }
          const result = withActiveStep(traceStep, run);
          const { event: rawEvent = eventObj } = eventObj;
          get().eventsSlice.settleActionStep(traceStep, normalizeEventAction(rawEvent), result);
          return result;
        },
        // A debounced action waits; the steps after it run first.
        onDelay: (args, wait) => {
          const step = args[5];
          if (!step) return;
          get().debugger.updateTraceStep(step, {
            status: 'delayed',
            delayedMs: wait,
            reason: `Waits ${wait} ms (debounce), so the steps below it run first`,
          });
        },
        // A newer call within the wait replaced it.
        onDrop: (args) =>
          get().debugger.settleTraceStep(args[5], {
            status: 'skipped',
            reason: 'Replaced by a newer run within its debounce wait',
          }),
      }
    ),
    /**
     * Ends an action's step from what the action returned. A query run's step is ended by runQuery, which knows how the
     * query went (it resolves on failure too); a step that something already ended (logError) stays as it is.
     */
    settleActionStep: (step, event, result) => {
      if (!step) return;
      const { settleTraceStep } = get().debugger;
      const ok = () => settleTraceStep(step, { status: 'ok' });
      if (result && typeof result.then === 'function') {
        result.then(ok, (error) => settleTraceStep(step, { status: 'failed', reason: error?.message || 'Failed' }));
        return;
      }
      // No promise back from a query run: runQuery stopped early (a confirmation, a disabled query) and set the step.
      if (event?.actionId === 'run-query' && result === undefined) return;
      ok();
    },

    generateAppActions: (queryId, mode, isPreview = false, moduleId = 'canvas', trace = null, profileParent) => {
      const {
        getCurrentPageComponents,
        dataQuery,
        eventsSlice,
        queryPanel,
        modules,
        isTJDarkMode,
        globalSettings: { appMode },
      } = get();
      const { previewQuery } = queryPanel;
      // A RunJS query's actions are steps under its own step when it runs in a trace.
      const executeAction = (event, actionMode, customVariables, actionModuleId) =>
        eventsSlice.executeAction(
          event,
          actionMode,
          customVariables,
          actionModuleId,
          null,
          trace,
          startDispatch(profileParent)
        );
      const currentComponents = Object.entries(getCurrentPageComponents(moduleId));

      const runQuery = (queryName = '', parameters, moduleId = 'canvas', callbackFns, runOptions) => {
        const query = dataQuery.queries.modules[moduleId].find((query) => {
          const isFound = query.name === queryName;
          if (isPreview) {
            return isFound;
          } else {
            return isFound && isQueryRunnable(query);
          }
        });

        const processedParams = {};
        if (_.isEmpty(query) || queryId === query?.id) {
          const errorMsg = queryId === query?.id ? 'Cannot run query from itself' : 'Query not found';
          toast.error(errorMsg);
          return;
        }

        runArgNames(query).forEach((name) => parameters && (processedParams[name] = parameters?.[name]));

        if (isPreview) {
          return previewQuery(query, true, processedParams, moduleId, callbackFns, trace);
        }

        const event = {
          actionId: 'run-query',
          sourceQueryId: queryId,
          queryId: query.id,
          queryName: query.name,
          parameters: processedParams,
          callbackFns,
          refreshCache: runOptions?.refreshCache === true,
        };

        return executeAction(event, mode, {}, moduleId);
      };

      const resetQuery = (queryName = '') => {
        const query = dataQuery.queries.modules[moduleId].find((query) => query.name === queryName);
        if (query) {
          return executeAction(
            {
              actionId: 'reset-query',
              queryId: query.id,
            },
            mode,
            {},
            moduleId
          );
        }
      };

      const abortQuery = (queryName = '') => {
        const query = dataQuery.queries.modules[moduleId].find((query) => query.name === queryName);
        if (query) {
          return executeAction(
            {
              actionId: 'abort-query',
              queryId: query.id,
            },
            mode,
            {},
            moduleId
          );
        }
      };

      const setVariable = (key = '', value = '') => {
        if (key) {
          const event = {
            actionId: 'set-custom-variable',
            key,
            value,
          };
          return executeAction(event, mode, {}, moduleId);
        }
      };

      // const setVariables = (variables = {}) => {
      //   if (!variables || typeof variables !== 'object' || Array.isArray(variables)) return;

      //   const event = {
      //     actionId: 'set-custom-variables',
      //     variables,
      //   };
      //   return executeAction(event, mode, {}, moduleId);
      // };

      const getVariable = (key = '') => {
        if (key) {
          const event = {
            actionId: 'get-custom-variable',
            key,
          };
          return executeAction(event, mode, {}, moduleId);
        }
      };

      const unsetAllVariables = () => {
        const event = {
          actionId: 'unset-all-custom-variables',
        };
        return executeAction(event, mode, {});
      };

      const unSetVariable = (key = '') => {
        if (key) {
          const event = {
            actionId: 'unset-custom-variable',
            key,
          };
          return executeAction(event, mode, {}, moduleId);
        }
      };

      const showAlert = (alertType = '', message = '') => {
        const event = {
          actionId: 'show-alert',
          alertType,
          message,
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const logout = () => {
        const event = {
          actionId: 'logout',
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const showModal = (modalName = '') => {
        let modal = '';
        for (const [key, value] of currentComponents) {
          if (value.component.name === modalName) {
            modal = key;
          }
        }
        const event = {
          actionId: 'show-modal',
          modal,
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const closeModal = (modalName = '') => {
        let modal = '';
        for (const [key, value] of currentComponents) {
          if (value.component.name === modalName) {
            modal = key;
          }
        }

        const event = {
          actionId: 'close-modal',
          modal,
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const setLocalStorage = (key = '', value = '') => {
        const event = {
          actionId: 'set-localstorage-value',
          key,
          value,
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const copyToClipboard = (contentToCopy = '') => {
        const event = {
          actionId: 'copy-to-clipboard',
          contentToCopy,
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const goToApp = (slug = '', queryParams = []) => {
        const event = {
          actionId: 'go-to-app',
          source: 'app-action',
          slug,
          queryParams,
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const generateFile = (fileName, fileType, data) => {
        if (!fileName || !fileType || !data) {
          return toast.error('Action failed: fileName, fileType and data are required');
        }

        const event = {
          actionId: 'generate-file',
          fileName,
          data,
          fileType,
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const setPageVariable = (key = '', value = '') => {
        const event = {
          actionId: 'set-page-variable',
          key,
          value,
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const getPageVariable = (key = '') => {
        const event = {
          actionId: 'get-page-variable',
          key,
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const unsetAllPageVariables = () => {
        const event = {
          actionId: 'unset-all-page-variables',
        };
        return executeAction(event, mode, {});
      };

      const unsetPageVariable = (key = '') => {
        const event = {
          actionId: 'unset-page-variable',
          key,
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const switchPage = (pageHandle, queryParams = [], moduleId = 'canvas') => {
        if (isPreview) {
          mode != 'view' &&
            toast('Page will not be switched for query preview', {
              icon: '⚠️',
            });
          return Promise.resolve();
        }
        const pages = modules[moduleId].pages;
        const transformedPageHandle = pageHandle?.toLowerCase();
        const pageId = pages.find((page) => page.handle === transformedPageHandle)?.id;

        if (!pageId) {
          mode === 'edit' &&
            toast('Valid page handle is required', {
              icon: '⚠️',
            });
          return Promise.resolve();
        }

        const event = {
          actionId: 'switch-page',
          pageId,
          queryParams,
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const logInfo = (log, isFromTransformation) => {
        const query = dataQuery.queries.modules['canvas'].find((query) => query.id == queryId);
        const error = new Error();
        const stackLine = error.stack.split('\n')[isFromTransformation ? 3 : 2];
        const lineNumberMatch = stackLine.match(/:(\d+):\d+\)$/);
        const lineNumber = lineNumberMatch ? lineNumberMatch[1] : 'unknown';
        const event = {
          actionId: 'log-info',
          key: `${query.name}${isFromTransformation ? ', transformation' : ''}, line ${lineNumber - 2}`,
          description: log,
          eventType: 'customLog',
          query,
          source: querySource(query?.id, isFromTransformation ? 'transformation' : 'code', lineNumber - 2),
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const logError = (log, isFromTransformation = false) => {
        const query = dataQuery.queries.modules['canvas'].find((query) => query.id == queryId);
        const error = new Error();
        const stackLine = error.stack.split('\n')[isFromTransformation ? 3 : 2];
        const lineNumberMatch = stackLine.match(/:(\d+):\d+\)$/);
        const lineNumber = lineNumberMatch ? lineNumberMatch[1] : 'unknown';
        const event = {
          actionId: 'log-error',
          key: `${query.name}${isFromTransformation ? ', transformation' : ''}, line ${lineNumber - 2}`,
          description: log,
          eventType: 'customLog',
          query,
          source: querySource(query?.id, isFromTransformation ? 'transformation' : 'code', lineNumber - 2),
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const log = (log, isFromTransformation = false) => {
        const query = dataQuery.queries.modules['canvas'].find((query) => query.id == queryId);
        const error = new Error();
        const stackLine = error.stack.split('\n')[isFromTransformation ? 3 : 2];
        const lineNumberMatch = stackLine.match(/:(\d+):\d+\)$/);
        const lineNumber = lineNumberMatch ? lineNumberMatch[1] : 'unknown';
        const event = {
          actionId: 'log',
          key: `${query.name}${isFromTransformation ? ', transformation' : ''}, line ${lineNumber - 2}`,
          description: log,
          eventType: 'customLog',
          query,
          source: querySource(query?.id, isFromTransformation ? 'transformation' : 'code', lineNumber - 2),
        };
        return executeAction(event, mode, {}, moduleId);
      };

      const toggleAppMode = (value) => {
        if (appMode !== 'auto') {
          return;
        }
        if (value && value !== 'light' && value !== 'dark') {
          return;
        }
        if (!value) {
          value = isTJDarkMode ? 'light' : 'dark';
        }

        const event = {
          actionId: 'toggle-app-mode',
          appMode: value,
        };
        return executeAction(event, mode, {});
      };

      const scrollComponentInToView = (componentName, eventObj = {}, moduleId = 'canvas') => {
        let componentId = '';
        const { behaviour = 'smooth', block = 'nearest' } = eventObj;
        for (const [key, value] of currentComponents) {
          if (value.component.name === componentName) {
            componentId = key;
          }
        }
        const event = {
          actionId: 'scroll-component-into-view',
          componentId,
          scrollBehaviour: behaviour,
          scrollBlock: block,
        };
        return executeAction(event, mode, {}, moduleId);
      };

      return {
        runQuery,
        setVariable,
        // setVariables,
        getVariable,
        unsetAllVariables,
        unSetVariable,
        showAlert,
        logout,
        showModal,
        closeModal,
        setLocalStorage,
        copyToClipboard,
        goToApp,
        generateFile,
        setPageVariable,
        getPageVariable,
        unsetAllPageVariables,
        unsetPageVariable,
        switchPage,
        logInfo,
        log,
        logError,
        toggleAppMode,
        resetQuery,
        abortQuery,
        scrollComponentInToView,
      };
    },
    // Selectors
    getEventsByComponentsId: (componentId, moduleId = 'canvas') => {
      const { eventsSlice } = get();
      return eventsSlice.module[moduleId]?.events?.filter((event) => event.sourceId === componentId);
    },

    getEventsUpdatedLoader: (moduleId = 'canvas') => {
      return get().eventsSlice.module[moduleId].eventsUpdatedLoader;
    },
    getEventsCreatedLoader: (moduleId = 'canvas') => {
      return get().eventsSlice.module[moduleId].eventsCreatedLoader;
    },
    getActionsUpdatedLoader: (moduleId = 'canvas') => {
      return get().eventsSlice.module[moduleId].actionsUpdatedLoader;
    },
    getEventToDeleteLoaderIndex: (moduleId = 'canvas') => {
      return get().eventsSlice.module[moduleId].eventToDeleteLoaderIndex;
    },
    performDeletionUpdationAndCreationOfEvents: (eventsInfo, moduleId = 'canvas') => {
      if (!(eventsInfo?.delete?.length || eventsInfo?.update?.length || eventsInfo?.create?.length)) return;

      const eventIdsToDelete = new Set(eventsInfo.delete ?? []);
      const eventToUpdate = new Map(eventsInfo.update?.map((event) => [event.id, event]) ?? []);
      const eventsToCreate = eventsInfo.create ?? [];

      const isCreateOnly = !eventIdsToDelete.size && !eventToUpdate.size && eventsToCreate.length > 0;

      set(
        (state) => {
          const eventsValueInState = state.eventsSlice.module[moduleId].events;

          if (isCreateOnly) {
            eventsValueInState.push(...eventsToCreate);
            return;
          }

          const updatedEvents = [];

          for (const event of eventsValueInState) {
            if (eventIdsToDelete.has(event.id)) continue; // Skip pushing event if it's present in eventIdsToDelete

            // Use updated event if exists, otherwise keep original
            updatedEvents.push(eventToUpdate.get(event.id) ?? event);
          }

          // Append new events
          if (eventsToCreate.length) updatedEvents.push(...eventsToCreate);

          state.eventsSlice.module[moduleId].events = updatedEvents;
        },
        false,
        'performDeletionUpdationAndCreationOfEvents'
      );
    },
  },
});
