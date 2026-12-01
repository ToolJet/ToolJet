import { appVersionService } from '@/_services';
import { componentTypes, componentTypeDefinitionMap } from '@/AppBuilder/WidgetManager';
import {
  resolveDynamicValues,
  checkSubstringRegex,
  hasArrayNotation,
  parsePropertyPath,
} from '@/AppBuilder/_stores/utils';
import { extractAndReplaceReferencesFromString } from '@/AppBuilder/_stores/ast';
import { deepClone } from '@/_helpers/utilities/utils.helpers';
import { cloneDeep, merge, set as lodashSet, isEmpty } from 'lodash';
import {
  computeComponentName,
  getDropTargetLabel,
  getAllChildComponents,
  getParentWidgetFromId,
  wouldCreateParentCycle,
} from '@/AppBuilder/AppCanvas/appCanvasUtils';
import { pageConfig } from '@/AppBuilder/RightSideBar/PageSettingsTab/pageConfig';
import { RIGHT_SIDE_BAR_TAB } from '@/AppBuilder/RightSideBar/rightSidebarConstants';
import { DEFAULT_COMPONENT_STRUCTURE } from './resolvedSlice';
import { savePageChanges } from './pageMenuSlice';
import { toast } from 'react-hot-toast';
import {
  RESTRICTED_WIDGETS_CONFIG,
  RESTRICTED_WIDGET_SLOTS_CONFIG,
} from '@/AppBuilder/WidgetManager/configs/restrictedWidgetsConfig';
import moment from 'moment';
import { getDateTimeFormat } from '@/_helpers/appUtils';
import { findHighestLevelofSelection, computeAutoMobileLayout } from '@/AppBuilder/AppCanvas/Grid/gridUtils';
import { INPUT_COMPONENTS_FOR_FORM } from '@/AppBuilder/RightSideBar/Inspector/Components/Form/constants';
import {
  ROW_SCOPED_WIDGET_TYPES,
  NESTING_LEVEL_LIMITS,
  isRowScopedParent,
  PROGRESS_LABEL_KEYS,
} from '@/AppBuilder/AppCanvas/appCanvasConstants';
import {
  calculateInputCanvasHeight,
  resolveInputCanvasAlignment,
  resolveInputCanvasLabelLength,
} from './componentsSliceUtils';
import { extractQueryReferences } from '@/AppBuilder/_utils/queryPanel';
import { createDefaultFlexChildLayout } from '@/AppBuilder/Widgets/FlexContainer/flexContainer.utils';
import { isSdkComponentType } from '@/AppBuilder/_helpers/sdkComponentTypes';
import { packSlotRestrictionType, restrictedTypeOf } from '@/AppBuilder/_helpers/packDropRestrictions';
import { replaceIdsWithName as replaceIdsWithNameUsing } from '@/AppBuilder/_stores/utils/replaceIdsWithName';
import { VARIABLE_DEFINITION_NODE_SUFFIX } from './variablesSlice';
import { isCompareFrame, withoutCompareNavigation } from '@/AppBuilder/_utils/compareFrame';
import { utilityFuncForNameSeed } from '@/_helpers/utils';
import * as pageRoots from '@ee/modules/CodeMode/AppBuilder/_hooks/codePageRoot';
import { keepInPlaceOnDelete } from '@/AppBuilder/_stores/dynamicHeight/dropPlan';

const withoutCodePageRoots = pageRoots.withoutCodePageRoots ?? ((ids) => ids || []);
import { dropMovedComponentKeys } from '@/AppBuilder/_stores/utils/dropMovedComponentKeys';
import { MOVED_COMPONENT_KEYS } from '@tooljet/widget-definitions';

// calculateMoveableBoxHeightWithId runs per component per reflow pass, so keep the membership test O(1).
const INPUT_COMPONENTS_FOR_FORM_SET = new Set(INPUT_COMPONENTS_FOR_FORM);

// ======================
// SECTION: Query re-run on dependency change
// ======================

// Debounce timers for query re-runs triggered by dependency changes
const queryRerunTimers = new Map();

// Modules whose initial-load / page-switch exposed-value flush is in progress.
// Dependency-triggered query re-runs for those modules are suppressed.
const suppressedQueryRerunModules = new Set();

// Debounce delay for dependency-triggered query re-runs.
// RunJS/RunPy are blocked at registerQueryDependencies and never reach here.
function scheduleQueryRerun(queryId, queryName, kind, moduleId, getStore) {
  // Skip re-runs cascading from the initial-load / page-switch settle for this module.
  if (suppressedQueryRerunModules.has(moduleId)) return;
  if (queryRerunTimers.has(queryId)) {
    clearTimeout(queryRerunTimers.get(queryId));
  }
  const delay = 500;
  const timerId = setTimeout(() => {
    queryRerunTimers.delete(queryId);
    const store = getStore();
    const query = store.dataQuery?.queries?.modules?.[moduleId]?.find((q) => q.id === queryId);
    if (query?.options?.runOnDependencyChange) {
      store.queryPanel.runQuery(queryId, queryName, undefined, undefined, {}, false, false, moduleId);
    }
  }, delay);
  queryRerunTimers.set(queryId, timerId);
}

/** Clear any pending rerun timer for a query (e.g., on deletion). */
export function clearQueryRerunTimer(queryId) {
  if (queryRerunTimers.has(queryId)) {
    clearTimeout(queryRerunTimers.get(queryId));
    queryRerunTimers.delete(queryId);
  }
}

/** Clear ALL pending rerun timers (e.g., on page switch). */
function clearAllQueryRerunTimers() {
  queryRerunTimers.forEach((timerId) => clearTimeout(timerId));
  queryRerunTimers.clear();
}

/** Suppress dependency-triggered query re-runs for a given module during initial-load or page-switch settle. */
export function setSuppressQueryRerun(moduleId, value) {
  if (value) suppressedQueryRerunModules.add(moduleId);
  else suppressedQueryRerunModules.delete(moduleId);
}

// ======================
// END SECTION: Query re-run on dependency change
// ======================

// Gate for resolving nested arrays, which can be user data of any size (eg. TreeSelect option trees)
const hasDynamicValue = (value) => {
  const pending = [value];
  while (pending.length) {
    const current = pending.pop();
    if (typeof current === 'string') {
      if (current.includes('{{') && current.includes('}}')) return true;
    } else if (current && typeof current === 'object') {
      for (const entry of Object.values(current)) pending.push(entry);
    }
  }
  return false;
};

// Arrays are objects too, so entries that are themselves arrays do not count as per-key resolvable values
const hasObjectEntry = (items) => items.some((item) => item && typeof item === 'object' && !Array.isArray(item));
// ---------------------------------------------------------------------------
// Periodic query re-runs ("Run this query periodically" query setting).
// Unlike the dependency-change debounce above, these are long-lived timers that
// survive page navigation (a health-check query keeps polling) and are only torn
// down on full app teardown, query delete, auto-pause after failures, or pause (toggle-off idles them).
// Per product: "time to the next run is always calculated from the last run." So
// these are self-re-arming one-shot setTimeouts (NOT a fixed-rate setInterval):
// every run of the query — manual, event, page/app load, or a periodic tick —
// re-anchors the next run to now + interval (see reconcileQueryPeriodicRun).
// Every map below is keyed per module instance AND query (periodicKey). A module placed twice on a
// page loads the same queries, with the same ids, into two namespaces (moduleId = the module
// component's id); keyed by query id alone, the second instance's run would take the timer from the
// first. The app's own queries use moduleId 'canvas'.
// ---------------------------------------------------------------------------
const periodicKey = (moduleId, queryId) => `${moduleId}::${queryId}`;
const queryPeriodicTimers = new Map(); // key -> { queryId, moduleId, timeoutId, intervalMs, getStore, idle }
// Queries explicitly paused via the pausePeriodicRun CSA. Reconcile must not
// auto-restart these (a manual run / option edit shouldn't override a pause).
const pausedPeriodicQueries = new Set(); // keys
// The current run chain per query: armed by its first run, ended by clearPeriodicTimer. Holds the
// consecutive failed periodic runs for the `pauseAfterFailures` auto-pause. A tick keeps a reference
// to its chain, so a run that settles after its chain ended (teardown, then a re-arm with the same
// query id) can't count toward, or pause, the new chain.
const periodicChains = new Map(); // key -> { failures }
// Queries whose tick fell while the tab was hidden; each runs once when the tab is visible again.
const missedWhileHidden = new Set(); // keys
let visibilityListenerAdded = false;
// setTimeout stores its delay as a signed 32-bit int (~24.8 days); a larger delay overflows and
// fires almost immediately, which would re-run the query back to back.
const MAX_PERIODIC_INTERVAL_MS = 2 ** 31 - 1;
// Shortest gap between an idle chain's option checks. A chain is idle while its toggle is off or its
// interval is invalid; it re-checks so a changed fx value can resume polling. Without this floor a
// 10 ms query would wake the page about 100 times a second while nothing runs.
// - 250 ms keeps that down to 4 checks a second per idle query (each resolves two options and
//   schedules a timer), yet resuming via fx still feels close to immediate.
// - It only applies to intervals shorter than this; slower queries re-check at their own interval.
// - Editor edits don't wait for it: updateDataQuery calls reconcileQueryPeriodicRun, which
//   restarts an idle chain right away.
// TODO: re-check on dependency-graph changes to the toggle/interval references instead of polling,
// keeping a slow fallback for untracked expressions such as `{{new Date().getHours() < 18}}`.
const IDLE_RECHECK_MS = 250;
// Last invalid `pauseAfterFailures` value warned about per query, so each bad value warns once.
const warnedFailureThresholds = new Map();

// `pauseAfterFailures` as a whole number of failures, or null for "never pause". The default is 0:
// empty, unset and 0 all mean never pause. Positive fractions round up (2.5 → pause after the 3rd
// failure). Any other value is invalid and falls back to 0, with one warning per bad value.
function resolveFailureThreshold(query, moduleId, store) {
  const raw = store.getResolvedValue(query.options?.pauseAfterFailures, {}, moduleId);
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) return null;
  // Only numbers and numeric strings count: Number() would turn true and [1] into 1.
  const num = typeof raw === 'number' || typeof raw === 'string' ? Number(raw) : NaN;
  if (num === 0) return null;
  const threshold = Number.isFinite(num) && num > 0 ? Math.ceil(num) : null;
  const key = periodicKey(moduleId, query.id);
  if (num !== threshold && warnedFailureThresholds.get(key) !== String(raw)) {
    warnedFailureThresholds.set(key, String(raw));
    store.debugger?.log({
      logLevel: 'warning',
      type: 'query',
      kind: query.kind,
      key: query.name,
      message: `Pause after failures "${raw}" is not a positive whole number; ${
        threshold ? `using ${threshold}.` : 'using 0, so periodic runs will not auto-pause.'
      }`,
      errorTarget: 'Queries',
    });
  }
  return threshold;
}

function runMissedPeriodicTicks() {
  if (document.hidden) return;
  missedWhileHidden.forEach((key) => {
    const entry = queryPeriodicTimers.get(key);
    // Fire the tick now; it re-arms itself with the real interval.
    if (entry) armPeriodicTimer(entry.queryId, entry.moduleId, entry.intervalMs, entry.getStore, { delayMs: 0 });
  });
  missedWhileHidden.clear();
}

// Track a periodic run's outcome and stop the timer once `pauseAfterFailures` consecutive runs
// failed. Only ticks are counted; running the query again (manually / event) re-arms it.
// A result from a chain that has since ended is ignored.
function recordPeriodicRunResult(query, moduleId, store, status, chain) {
  const key = periodicKey(moduleId, query.id);
  if (periodicChains.get(key) !== chain) return;
  if (status === 'ok') {
    chain.failures = 0;
    return;
  }
  if (status !== 'failed') return; // aborted / skipped runs don't count either way
  chain.failures += 1;
  const { failures } = chain;
  const threshold = resolveFailureThreshold(query, moduleId, store);
  if (!threshold || failures < threshold || !queryPeriodicTimers.has(key)) return;
  clearPeriodicTimer(query.id, { moduleId });
  store.debugger?.log({
    logLevel: 'warning',
    type: 'query',
    kind: query.kind,
    key: query.name,
    message: `Periodic run paused after ${failures} consecutive failures. Run the query to resume.`,
    errorTarget: 'Queries',
  });
}

// Resolve the current desired state from a query's options. `runPeriodically`
// may be a boolean (fx off) or a `{{…}}` expression (fx on); `queryRunInterval`
// may be a number, a numeric string, or an expression resolving to either; anything else
// (a boolean, an array, an object, a blank string) is invalid. Returns the run decision
// plus the capped interval (null when it shouldn't run / is invalid). There is no floor: a tick
// is skipped while the previous run is in flight, so runs never overlap.
function resolvePeriodicConfig(query, moduleId, store) {
  const options = query?.options || {};
  const shouldRun = !!store.getResolvedValue(options.runPeriodically, {}, moduleId);
  if (!shouldRun) return { shouldRun: false, intervalMs: null };
  const rawInterval = store.getResolvedValue(options.queryRunInterval, {}, moduleId);
  // Number() alone would turn true and [1] into 1 (a 1 ms loop) and ' ' into 0.
  const isNumeric = typeof rawInterval === 'number' || (typeof rawInterval === 'string' && rawInterval.trim() !== '');
  const num = isNumeric ? Number(rawInterval) : NaN;
  // shouldRun stays true so the caller can tell "misconfigured interval" apart from
  // "toggle off" and warn once on a real start attempt (not on every reconcile).
  if (!Number.isFinite(num) || num <= 0) {
    return { shouldRun: true, intervalMs: null, invalid: true, rawInterval };
  }
  return {
    shouldRun: true,
    intervalMs: Math.min(num, MAX_PERIODIC_INTERVAL_MS),
  };
}

// Arm (or re-arm) the one-shot timer that runs the query once, `intervalMs` from now.
// The tick re-arms itself, so the chain continues; re-resolving config each tick lets a
// changed fx interval / toggle-off take effect without an explicit reconcile.
// `idle` marks a chain whose toggle/fx is off or interval invalid: it keeps checking at the last
// valid interval (at least IDLE_RECHECK_MS) without running, so re-enabling or fixing it resumes
// polling with no extra run.
function armPeriodicTimer(queryId, moduleId, intervalMs, getStore, { delayMs = intervalMs, idle = false } = {}) {
  // Idempotent: clear any pending timer before scheduling (avoids HMR/re-run dupes and
  // resets the clock when a fresh run re-anchors the next tick).
  const key = periodicKey(moduleId, queryId);
  if (queryPeriodicTimers.has(key)) {
    clearTimeout(queryPeriodicTimers.get(key).timeoutId);
  }
  if (!periodicChains.has(key)) periodicChains.set(key, { failures: 0 });
  const chain = periodicChains.get(key);
  const timeoutId = setTimeout(() => {
    const store = getStore();
    const query = store.dataQuery?.queries?.modules?.[moduleId]?.find((q) => q.id === queryId);
    if (!query || pausedPeriodicQueries.has(key)) {
      clearPeriodicTimer(queryId, { moduleId });
      return;
    }
    const { shouldRun, intervalMs: nextMs, invalid } = resolvePeriodicConfig(query, moduleId, store);
    if (!shouldRun || invalid) {
      // Go idle: keep the last valid interval for when it resumes, but check no more often than
      // IDLE_RECHECK_MS.
      armPeriodicTimer(queryId, moduleId, intervalMs, getStore, {
        delayMs: Math.max(intervalMs, IDLE_RECHECK_MS),
        idle: true,
      });
      return;
    }
    // Re-arm BEFORE running so the chain survives even when this tick skips the run.
    // (A run that completes will itself re-arm via reconcileQueryPeriodicRun; arming
    // here too is idempotent and keeps the loop alive across skipped/in-flight ticks.)
    armPeriodicTimer(queryId, moduleId, nextMs, getStore);
    // Skip the actual run if a previous run is still in flight (no overlap / pile-up).
    if (store.getAllExposedValues(moduleId)?.queries?.[queryId]?.isLoading) return;
    // Skip while the query is disabled: runQuery would log "Query skipped" (and toast the
    // disabled message) on every tick. The chain stays armed so re-enabling resumes it.
    if (query.options?.disableQuery && store.getResolvedValue(query.options.disableQuery, {}, moduleId)) return;
    // Pause in inactive tabs unless the query opts into background runs; catch up once on return.
    if (document.hidden && !query.options?.runPeriodicallyInBackground) {
      missedWhileHidden.add(key);
      return;
    }
    // Run in the module's current mode so released/public apps don't toast errors on
    // every failing tick (runQuery only toasts when mode !== 'view').
    const mode = store.modeStore?.modules?.[moduleId]?.currentMode || 'edit';
    // The outcome comes from runQuery's onSuccess / onFailure callbacks, which every query kind calls.
    // Its resolved value can't be trusted for this: a failed RunJS or RunPy run resolves with the
    // inner error object, which has no `status`, so it would never count as a failure. Runs that
    // settle without a callback (blocked, refused) fall back to the resolved status; aborts call neither
    // and resolve 'aborted', which doesn't count either way.
    let outcome;
    const callbackFns = {
      onSuccess: () => (outcome = 'ok'),
      onFailure: () => (outcome = 'failed'),
    };
    // confirmed=true so periodic ticks bypass the "request confirmation" modal.
    Promise.resolve(
      store.queryPanel.runQuery(
        queryId,
        query.name,
        true,
        mode,
        {},
        undefined,
        undefined,
        false,
        false,
        moduleId,
        callbackFns
      )
    )
      .then((result) => recordPeriodicRunResult(query, moduleId, getStore(), outcome ?? result?.status, chain))
      .catch(() => recordPeriodicRunResult(query, moduleId, getStore(), 'failed', chain));
  }, delayMs);
  queryPeriodicTimers.set(key, { queryId, moduleId, timeoutId, intervalMs, getStore, idle });
  if (!visibilityListenerAdded) {
    document.addEventListener('visibilitychange', runMissedPeriodicTicks);
    visibilityListenerAdded = true;
  }
}

function clearPeriodicKey(key, forgetPaused) {
  if (queryPeriodicTimers.has(key)) {
    clearTimeout(queryPeriodicTimers.get(key).timeoutId);
    queryPeriodicTimers.delete(key);
  }
  periodicChains.delete(key);
  missedWhileHidden.delete(key);
  if (forgetPaused) {
    pausedPeriodicQueries.delete(key);
    warnedFailureThresholds.delete(key);
  }
}

// Every key the scheduler holds anything for, so a clear also reaches a paused query with no timer.
const allPeriodicKeys = () =>
  new Set([...queryPeriodicTimers.keys(), ...pausedPeriodicQueries, ...periodicChains.keys()]);

/**
 * Stop and forget a query's periodic timer (e.g., on delete / auto-pause).
 * With `moduleId`, only that module instance's timer; without it, the query's timer in every
 * instance — the delete path, since a deleted query is gone from every placed copy.
 * `forgetPaused` also drops the pause — pass it only from the delete path. Reconcile/toggle-off
 * must NOT forget the pause (pause survives edits), and pauseQueryPeriodicRun relies on the default
 * (it adds to the set then clears).
 */
export function clearPeriodicTimer(queryId, { forgetPaused = false, moduleId } = {}) {
  if (moduleId !== undefined) {
    clearPeriodicKey(periodicKey(moduleId, queryId), forgetPaused);
    return;
  }
  const suffix = `::${queryId}`;
  allPeriodicKeys().forEach((key) => key.endsWith(suffix) && clearPeriodicKey(key, forgetPaused));
}

/**
 * Stop every periodic timer of one module instance, and forget its pauses: used when the
 * instance unmounts (deleted from the canvas, or its page left), since its namespace stays in the
 * store and its ticks would otherwise keep running queries for components no longer on screen.
 */
export function clearModulePeriodicTimers(moduleId) {
  const prefix = `${moduleId}::`;
  allPeriodicKeys().forEach((key) => key.startsWith(prefix) && clearPeriodicKey(key, true));
}

/** Stop ALL periodic timers (full app teardown only — NOT page switch). */
export function clearAllPeriodicTimers() {
  queryPeriodicTimers.forEach(({ timeoutId }) => clearTimeout(timeoutId));
  queryPeriodicTimers.clear();
  pausedPeriodicQueries.clear();
  periodicChains.clear();
  missedWhileHidden.clear();
  warnedFailureThresholds.clear();
}

/**
 * Bring a query's periodic timer in line with its current options.
 * - Called from runQuery (allowStart=true): every run (re)anchors the next run to now +
 *   interval, so "time to the next run is always calculated from the last run" — a manual
 *   or event-triggered run mid-cycle resets the clock, not just the first run.
 * - Called from updateDataQuery (allowStart=false): only adjusts an EXISTING timer when
 *   the resolved interval changed, so editing options never starts a timer for a query
 *   that hasn't run yet, and an unrelated edit doesn't reset a running query's clock.
 * Re-resolves the interval each call, so a changed fx interval re-anchors cleanly.
 */
export function reconcileQueryPeriodicRun(queryId, moduleId, getStore, { allowStart = true } = {}) {
  const store = getStore();
  const query = store.dataQuery?.queries?.modules?.[moduleId]?.find((q) => q.id === queryId);
  if (!query || pausedPeriodicQueries.has(periodicKey(moduleId, queryId))) {
    clearPeriodicTimer(queryId, { moduleId });
    return;
  }
  const { shouldRun, intervalMs, invalid, rawInterval } = resolvePeriodicConfig(query, moduleId, store);
  const existing = queryPeriodicTimers.get(periodicKey(moduleId, queryId));
  if (!shouldRun || invalid) {
    // Toggle off, or the interval is invalid → no runs. Warn once, only on a genuine start
    // attempt (a real run with no timer yet) — never on edits/ticks. An existing chain goes
    // idle rather than stopping, so turning it back on / fixing the interval resumes it.
    if (invalid && allowStart && !existing) {
      // eslint-disable-next-line no-console
      console.warn(
        `[runPeriodically] Query "${
          query?.name ?? query?.id
        }" has an invalid time interval (${rawInterval}); periodic run not started.`
      );
    }
    if (existing) existing.idle = true;
    return;
  }
  if (allowStart) {
    // A run just happened (manual / event / page-load / periodic tick): (re)arm so the
    // next run is measured from this run. Resets the clock even if the interval is unchanged.
    armPeriodicTimer(queryId, moduleId, intervalMs, getStore);
    return;
  }
  // Editor option edit: never start a timer for an unrun query; restart an idle one that was
  // just turned back on, or re-anchor a running one whose resolved interval changed.
  if (existing && (existing.idle || existing.intervalMs !== intervalMs)) {
    armPeriodicTimer(queryId, moduleId, intervalMs, getStore);
  }
}

/** Pause a query's periodic re-run in one module instance (pausePeriodicRun CSA). */
export function pauseQueryPeriodicRun(queryId, moduleId = 'canvas') {
  pausedPeriodicQueries.add(periodicKey(moduleId, queryId));
  clearPeriodicTimer(queryId, { moduleId });
}

/** Resume a previously-paused periodic re-run (resumePeriodicRun CSA). */
export function resumeQueryPeriodicRun(queryId, moduleId, getStore) {
  pausedPeriodicQueries.delete(periodicKey(moduleId, queryId));
  reconcileQueryPeriodicRun(queryId, moduleId, getStore, { allowStart: true });
}

// KeyValuePair field validation rules reference `cellValue`, which only exists when the field is validated,
// so they must reach the adapter unresolved (like Table column rules) instead of collapsing to '' here.
const isKeyValuePairFieldCustomRule = (componentType, property) =>
  componentType === 'KeyValuePair' && /^fields\[\d+\]\.customRule$/.test(property);

// Build the per-row components overlay used when resolving expressions inside
// a ListView. Without this overlay, `components.<sibling>` is the per-row array
// and `.value` access fails. Spreading `{ ...state, components: scopeCtx.scoped }`
// only spreads ~10 top-level keys (components, variables, queries, globals, page,
// etc.) — trivially cheap. When listviewId is null/no descendants, returns the
// raw state with scopeCtx=null and the caller skips updateRowScope.
function buildRowScopedState({ get, listviewId, moduleId }) {
  const state = get().getAllExposedValues(moduleId);
  const scopeCtx = listviewId ? get().prepareRowScope(state.components, listviewId, moduleId) : null;
  const scopedState = scopeCtx ? { ...state, components: scopeCtx.scoped } : state;
  return { state, scopeCtx, scopedState };
}

// Build a value resolver that applies a per-row components overlay when the
// caller is inside a ListView. Without this, expressions like
// `{{components.textinput1.value}}` evaluated during validation see the per-row
// array stored under `components.textinput1` instead of the current row's object.
// Mirrors the prepareRowScope/updateRowScope pattern used by setAllValueToComponent.
function buildRowScopedResolver({ get, nearestListviewId, rowIndex, moduleId, customResolveObjects }) {
  if (nearestListviewId && rowIndex !== undefined && rowIndex !== null) {
    const { scopeCtx, scopedState } = buildRowScopedState({
      get,
      listviewId: nearestListviewId,
      moduleId,
    });
    if (scopeCtx) {
      get().updateRowScope(scopeCtx, rowIndex);
      return (value) => {
        if (typeof value !== 'string' || !value.includes('{{') || !value.includes('}}')) {
          return value;
        }
        const re = extractAndReplaceReferencesFromString(
          value,
          get().modules[moduleId].componentNameIdMapping,
          get().modules[moduleId].queryNameIdMapping
        );
        return resolveDynamicValues(re.valueWithBrackets, scopedState, customResolveObjects, false, []);
      };
    }
  }
  return (value) => get().getResolvedValue(value, customResolveObjects, moduleId);
}
// TODO: page id to index mapping to be created and used across the state for current page access
const initialState = {
  modules: {
    canvas: {
      currentPageId: null,
      currentPageIndex: 0,
      pages: [],
      componentNameIdMapping: {},
      queryNameIdMapping: {},
      queryIdNameMapping: {},
      currentPageHandle: null,
    },
  },
  containerChildrenMapping: {
    canvas: [],
  },
  selectedComponents: [],
  showWidgetDeleteConfirmation: false,
  deleteTargetIsModuleEditor: false,
  // Components the open delete confirmation targets. Null means "whatever is selected
  // on the canvas"; the component tree sets it so it can delete a component without
  // stealing the canvas selection.
  widgetDeleteConfirmationTargets: null,
  focusedParentId: null,
  modalsOpenOnCanvas: [],
  showComponentPermissionModal: false,
};

export const createComponentsSlice = (set, get) => ({
  ...initialState,

  initializeComponentsSlice: (moduleId) => {
    set(
      (state) => {
        state.modules[moduleId] = { ...initialState.modules.canvas };
        state.containerChildrenMapping[moduleId] = [];
      },
      false,
      'initializeComponentsSlice'
    );
  },

  setPages: (pages = [], moduleId = 'canvas') => {
    // A moved key's old place stays in the database until its cleanup migration; release code reads only the new one.
    const loadedPages = dropMovedComponentKeys(pages, MOVED_COMPONENT_KEYS);
    set(
      (state) => {
        state.modules[moduleId].pages = Object.freeze(loadedPages);
      },
      false,
      'setPages'
    );
  },

  setPageSettings: (pageSettings = {}, moduleId) => {
    set(
      (state) => {
        state.pageSettings = isCompareFrame() ? withoutCompareNavigation(pageSettings) : pageSettings;
      },
      false,
      'setPageSettings'
    );
  },

  setCurrentPageId: (id, moduleId = 'canvas') => {
    set(
      (state) => {
        const currentPageIndex = state.modules[moduleId].pages.findIndex((page) => page.id === id);
        const currentPageComponents = state.modules[moduleId].pages[currentPageIndex]?.components || {};
        state.modules[moduleId].currentPageIndex = currentPageIndex;
        state.modules[moduleId].currentPageId = id;
        state.containerChildrenMapping[moduleId] = [];
        Object.entries(currentPageComponents).forEach(([componentId, component]) => {
          const parentId = component.component.parent || moduleId;
          if (!state.containerChildrenMapping[parentId]) {
            state.containerChildrenMapping[parentId] = [];
          }
          if (!state.containerChildrenMapping[parentId].includes(componentId)) {
            state.containerChildrenMapping[parentId].push(componentId);
          }
        });
      },
      false,
      'setCurrentPageId'
    );
  },
  setCurrentPageHandle: (handle, moduleId = 'canvas') => {
    set(
      (state) => {
        state.modules[moduleId].currentPageHandle = handle;
      },
      false,
      'setCurrentPageHandle'
    );
  },

  updateComponentDependencyGraph: (moduleId, newComponent) => {
    const { addNewComponentNameIdMapping, addToDependencyGraph, setResolvedComponent } = get();

    addNewComponentNameIdMapping(newComponent.id, newComponent.name, moduleId);

    // const dependencyGraph = { ...modules[moduleId].dependencyGraph };

    const resolvedComponentValues = addToDependencyGraph(moduleId, newComponent.id, newComponent.component);
    setResolvedComponent(newComponent.id, resolvedComponentValues, moduleId);

    set(
      (state) => {
        state.modules[moduleId].dependencyGraph = {
          ...state.modules[moduleId].dependencyGraph,
        };
      },
      false,
      'updateComponentDependencyGraph'
    );
  },

  addNewComponentNameIdMapping: (componentId, componentName, moduleId = 'canvas') => {
    set(
      (state) => {
        state.modules[moduleId].componentNameIdMapping[componentName] = componentId;
      },
      false,
      'addNewComponentNameIdMapping'
    );
    get().rebuildComponentHints(moduleId);
  },

  renameComponentNameIdMapping: (oldName, newName, moduleId = 'canvas') => {
    set((state) => {
      state.modules[moduleId].componentNameIdMapping[newName] = state.modules[moduleId].componentNameIdMapping[oldName];
      delete state.modules[moduleId].componentNameIdMapping[oldName];
    });
    get().rebuildComponentHints(moduleId);
  },

  deleteComponentNameIdMapping: (componentName, moduleId = 'canvas') => {
    set(
      (state) => {
        delete state.modules[moduleId].componentNameIdMapping[componentName];
      },
      false,
      'deleteComponentNameIdMapping'
    );
    get().rebuildComponentHints(moduleId);
  },

  setComponentNameIdMapping: (moduleId = 'canvas') => {
    const components = get().getCurrentPageComponents(moduleId);
    set(
      (state) => {
        Object.entries(components).forEach(([componentId, component]) => {
          state.modules[moduleId].componentNameIdMapping[component.component.name] = componentId;
        });
      },
      false,
      'setComponentNameIdMapping'
    );
  },

  setComponentName: (componentId, newName, moduleId = 'canvas') => {
    const { renameComponentNameIdMapping, saveComponentChanges, getCurrentPageIndex } = get();
    const currentPageIndex = getCurrentPageIndex(moduleId);
    let oldName = '';
    set(
      (state) => {
        oldName = state.modules[moduleId].pages[currentPageIndex].components[componentId].component.name;
        state.modules[moduleId].pages[currentPageIndex].components[componentId].component.name = newName;

        if (state.modules[moduleId].pages[currentPageIndex].components[componentId].name) {
          state.modules[moduleId].pages[currentPageIndex].components[componentId].name = newName;
        }
      },
      false,
      'setComponentName'
    );

    const diff = {
      [componentId]: { component: { name: newName } },
    };

    saveComponentChanges(diff, 'components', 'update', moduleId);
    renameComponentNameIdMapping(oldName, newName, moduleId);
  },

  setQueryMapping: (moduleId = 'canvas') => {
    const queries = get().dataQuery.getCurrentModuleQueries(moduleId);
    set((state) => {
      Object.values(queries).forEach(({ id, name }) => {
        state.modules[moduleId].queryNameIdMapping = {
          ...state.modules[moduleId].queryNameIdMapping,
          [name]: id,
        };
        state.modules[moduleId].queryIdNameMapping[id] = name;
      });
    });
  },

  addNewQueryMapping: (queryId, queryName, moduleId = 'canvas') => {
    set(
      (state) => {
        state.modules[moduleId].queryNameIdMapping[queryName] = queryId;
        state.modules[moduleId].queryIdNameMapping[queryId] = queryName;
      },
      false,
      'addNewQueryMapping'
    );
  },
  clearSelectedComponents: () =>
    set(
      (state) => {
        // Canvas selection only: the right panel's tab and subject stay exactly as they were.
        state.selectedComponents = [];
        state.isCanvasHeaderSelected = false;
        state.isCanvasFooterSelected = false;
      },
      false,
      'clearSelectedComponents'
    ),

  renameQueryMapping: (oldName, newName, queryId, moduleId = 'canvas') => {
    set((state) => {
      state.modules[moduleId].queryNameIdMapping[newName] = state.modules[moduleId].queryNameIdMapping[oldName];
      delete state.modules[moduleId].queryNameIdMapping[oldName];
      state.modules[moduleId].queryIdNameMapping[queryId] = newName;
    });
    get().rebuildQueryHints(moduleId);
  },

  deleteQueryMapping: (queryName, queryId, moduleId = 'canvas') => {
    set(
      (state) => {
        delete state.modules[moduleId].queryNameIdMapping[queryName];
        delete state.modules[moduleId].queryIdNameMapping[queryId];
      },
      false,
      'deleteQueryMapping'
    );
    get().rebuildQueryHints(moduleId);
  },

  generateDependencyGraphForRefs: (
    allRefs,
    key,
    paramType,
    property,
    unResolvedValue,
    isUpdate = false,
    moduleId = 'canvas'
  ) => {
    const { addDependency, updateDependency } = get();
    if (allRefs.length !== 0) {
      allRefs.forEach(({ entityType, entityNameOrId, entityKey }, index) => {
        const propertyValue = entityNameOrId
          ? `${entityType}.${entityNameOrId}.${entityKey}`
          : `${entityType}.${entityKey}`;
        const propertyPath = paramType === undefined ? `others.${key}` : `components.${key}.${paramType}.${property}`;
        if (isUpdate && index === 0) {
          updateDependency(propertyValue, propertyPath, unResolvedValue, moduleId);
        } else {
          addDependency(propertyValue, propertyPath, unResolvedValue, moduleId);
        }
      });
    }
  },

  updateResolvedValues: (
    componentId,
    paramType,
    property,
    value,
    component,
    componentResolvedValues = {},
    updatePassedValue = true,
    moduleId,
    skipResolve = false
  ) => {
    const {
      getCustomResolvableReference,
      findNearestSubcontainerAncestor,
      getCustomResolvables,
      setAllValueToComponent,
      getComponentDefinition,
      getBaseParentId,
    } = get();
    let customResolvables = {};
    const parentId = component?.parent;
    const componentDetails = { componentId, paramType, property };
    // Nearest row-scoped ancestor (Listview / Kanban / Table) — the one whose per-row customResolvables this component resolves against.
    const nearestRowScopedAncestorId = findNearestSubcontainerAncestor(parentId, moduleId);
    let index = nearestRowScopedAncestorId ? 0 : null;
    if (index !== null) {
      // For components nested inside row-scoped ancestors, build parentIndices by walking up the ancestor chain.
      // Row-scoped parent IDs don't contain row indices — the row info is only available at render time.
      // At drop time, we use index 0 for each row-scoped ancestor as a default for initial resolution.
      const parentIndices = [];

      // Walk up the ancestor chain starting from the nearest row-scoped ancestor's parent
      const nearestDef = getComponentDefinition(nearestRowScopedAncestorId, moduleId);
      let ancestorId = nearestDef?.component?.parent;
      const ancestorVisited = new Set();
      while (ancestorId) {
        const baseAncestorId = getBaseParentId(ancestorId) || ancestorId;
        if (ancestorVisited.has(baseAncestorId)) break;
        ancestorVisited.add(baseAncestorId);
        const ancestorDef = getComponentDefinition(baseAncestorId, moduleId);
        const ancestorType = ancestorDef?.component?.component;
        if (isRowScopedParent(ancestorType, ancestorId, baseAncestorId)) {
          // Add 0 at the beginning for each row-scoped ancestor (outer-most first)
          parentIndices.unshift(0);
        }
        ancestorId = ancestorDef?.component?.parent;
      }

      customResolvables = getCustomResolvables(nearestRowScopedAncestorId, null, moduleId, parentIndices);
    }
    if (!skipResolve && typeof value === 'string' && value?.includes('{{') && value?.includes('}}')) {
      let valueWithId, allRefs, valueWithBrackets;
      if (value === '{{true}}' || value === '{{false}}') {
        valueWithId = value;
        valueWithBrackets = value;
        allRefs = [];
      } else {
        const res = extractAndReplaceReferencesFromString(
          value,
          get().modules[moduleId].componentNameIdMapping,
          get().modules[moduleId].queryNameIdMapping
        );
        valueWithId = res.valueWithId;
        valueWithBrackets = res.valueWithBrackets;
        allRefs = res.allRefs;
      }
      if (index !== null) {
        const customResolvableRefs = getCustomResolvableReference(value, parentId, moduleId);
        if (customResolvableRefs.length > 0) {
          allRefs.push(...customResolvableRefs);
        }
      }
      if (updatePassedValue)
        setAllValueToComponent(
          componentDetails,
          valueWithBrackets,
          true,
          index,
          customResolvables,
          componentResolvedValues,
          moduleId
        );

      return {
        updatedValue: valueWithId,
        allRefs,
        unResolvedValue: valueWithBrackets,
        componentResolvedValues,
      };
    } else {
      if (updatePassedValue)
        setAllValueToComponent(
          componentDetails,
          value,
          false,
          index,
          customResolvables,
          componentResolvedValues,
          moduleId
        );
    }
    return {
      updatedValue: value,
      allRefs: [],
      unResolvedValue: value,
      componentResolvedValues,
    };
  },

  setAllValueToComponent: (
    componentDetails,
    value,
    shouldResolve = false,
    index,
    customResolvables,
    componentResolvedValues = {},
    moduleId
  ) => {
    const {
      getAllExposedValues,
      getComponentTypeFromId,
      getComponentDefinition,
      findNearestSubcontainerAncestor,
      updateRowScope,
    } = get();
    const { componentId, paramType, property } = componentDetails;
    const length = Object.keys(customResolvables).length;

    // Find nearest ListView for row-scoped component resolution
    const parentId = getComponentDefinition(componentId, moduleId)?.component?.parent;
    const nearestListviewId = parentId ? findNearestSubcontainerAncestor(parentId, moduleId) : null;

    const updateResolvedValueForNonNullIndex = (resolvedValue, idx) => {
      if (!componentResolvedValues[componentId] || Object.keys(componentResolvedValues[componentId]).length === 0) {
        componentResolvedValues[componentId] = [];
      }

      if (!componentResolvedValues[componentId][idx]) {
        componentResolvedValues[componentId][idx] =
          idx === 0 ? deepClone(DEFAULT_COMPONENT_STRUCTURE) : deepClone(componentResolvedValues[componentId][0]);
      }

      if (!componentResolvedValues[componentId][idx][paramType]) {
        componentResolvedValues[componentId][idx][paramType] = {};
      }

      if (hasArrayNotation(property)) {
        const keys = parsePropertyPath(property);
        lodashSet(
          componentResolvedValues,
          [componentId, idx, paramType, ...keys],
          getComponentTypeFromId(componentId, moduleId) === 'Table' ||
            isKeyValuePairFieldCustomRule(getComponentTypeFromId(componentId, moduleId), property)
            ? value
            : resolvedValue
        );
      } else {
        componentResolvedValues[componentId][idx][paramType][property] = resolvedValue;
      }
    };

    if (length === 0) {
      const resolvedValue = shouldResolve
        ? resolveDynamicValues(value, getAllExposedValues(moduleId), customResolvables, false, [])
        : value;

      if (index !== null) {
        updateResolvedValueForNonNullIndex(resolvedValue, index);
      } else {
        if (!componentResolvedValues[componentId] || Object.keys(componentResolvedValues[componentId]).length === 0) {
          componentResolvedValues[componentId] = deepClone(DEFAULT_COMPONENT_STRUCTURE);
        }

        if (!componentResolvedValues[componentId][paramType]) {
          componentResolvedValues[componentId][paramType] = {};
        }

        if (hasArrayNotation(property)) {
          const keys = parsePropertyPath(property);
          lodashSet(
            componentResolvedValues,
            [componentId, paramType, ...keys],
            getComponentTypeFromId(componentId, moduleId) === 'Table' ||
              isKeyValuePairFieldCustomRule(getComponentTypeFromId(componentId, moduleId), property)
              ? value
              : resolvedValue
          );
        } else {
          componentResolvedValues[componentId][paramType][property] = resolvedValue;
        }
      }
    } else {
      // Component is inside a ListView — resolve once per row with row-scoped components.
      //
      // How this works:
      //   1. getAllExposedValues returns the full state: { components, variables, queries, ... }
      //      where components['checkbox-uuid'] = [row0, row1, row2, ...] (per-row arrays)
      //   2. prepareRowScope creates a prototype overlay on state.components (done once)
      //   3. For each row, updateRowScope overwrites descendants on the overlay with that row's
      //      values, so the resolver sees e.g. components['checkbox-uuid'] = { value: true }
      //      instead of the full array
      //   4. scopedState holds a reference to the overlay object, so mutating the overlay
      //      in updateRowScope is automatically visible to the resolver — no need to recreate
      //      scopedState each iteration
      const { scopeCtx, scopedState } = buildRowScopedState({
        get,
        listviewId: nearestListviewId,
        moduleId,
      });

      for (let i = 0; i < length; i++) {
        // Mutate the overlay in place: swap descendant entries to row i's values
        if (scopeCtx) updateRowScope(scopeCtx, i);
        const resolvedValue = shouldResolve
          ? resolveDynamicValues(value, scopedState, customResolvables[i] || {}, false, [])
          : value;

        updateResolvedValueForNonNullIndex(resolvedValue, i);
      }
    }
  },

  setValueToComponent: (
    componentId,
    paramType,
    property,
    parentId,
    value,
    unResolvedValue,
    skipResolve = false,
    moduleId
  ) => {
    const {
      setResolvedComponentByProperty,
      getAllExposedValues,
      getCustomResolvables,
      getCustomResolvableReference,
      findNearestSubcontainerAncestor,
      getComponentDefinition,
      getBaseParentId,
      updateRowScope,
    } = get();

    let shouldResolve = false;
    const isInListview = !!findNearestSubcontainerAncestor(parentId, moduleId);

    if (
      typeof unResolvedValue === 'string' &&
      unResolvedValue?.includes('{{') &&
      unResolvedValue?.includes('}}') &&
      !skipResolve
    ) {
      shouldResolve = true;
    }

    if (!isInListview) {
      // Not in a ListView - simple case
      const resolvedValue = shouldResolve
        ? resolveDynamicValues(unResolvedValue, getAllExposedValues(moduleId), {}, false, [])
        : value;
      setResolvedComponentByProperty(componentId, paramType, property, resolvedValue, null, moduleId);
      return;
    }

    // Component is inside a ListView - need to handle N-level nesting
    // Build the parent hierarchy to find all ListView ancestors
    const listviewAncestors = [];
    let currentParentId = parentId;
    const listviewAncestorVisited = new Set();
    while (currentParentId) {
      const baseId = getBaseParentId?.(currentParentId) || currentParentId;
      if (listviewAncestorVisited.has(baseId)) break;
      listviewAncestorVisited.add(baseId);
      const parentDef = getComponentDefinition(baseId, moduleId);
      const parentType = parentDef?.component?.component;
      if (isRowScopedParent(parentType, currentParentId, baseId)) {
        listviewAncestors.unshift(baseId); // Add to front to maintain order from outer to inner
      }
      currentParentId = parentDef?.component?.parent;
    }

    if (listviewAncestors.length === 0) {
      // Fallback - shouldn't happen but handle gracefully
      const resolvedValue = shouldResolve
        ? resolveDynamicValues(unResolvedValue, getAllExposedValues(moduleId), {}, false, [])
        : value;
      setResolvedComponentByProperty(componentId, paramType, property, resolvedValue, null, moduleId);
      return;
    }

    // Get the innermost (immediate parent) ListView's customResolvables
    const innermostListview = listviewAncestors[listviewAncestors.length - 1];
    const baseCustomResolvables = getCustomResolvables(innermostListview, null, moduleId, []);

    // No rows announced yet, so the per-row walk below would drop the value. Write it flat instead;
    // updateChildComponentsLength seeds the rows from it.
    if (!baseCustomResolvables || Object.keys(baseCustomResolvables).length === 0) {
      // Row-referencing values resolve to nothing without rows, and seeding every row from that
      // garbage is worse than waiting: the listItem announcement rewrites them per row.
      if (shouldResolve && getCustomResolvableReference(unResolvedValue, parentId, moduleId).length > 0) return;
      const resolvedValue = shouldResolve
        ? resolveDynamicValues(unResolvedValue, getAllExposedValues(moduleId), {}, false, [])
        : value;
      setResolvedComponentByProperty(componentId, paramType, property, resolvedValue, null, moduleId);
      return;
    }

    // Helper function to recursively iterate through all index combinations
    const iterateNestedIndices = (resolvables, currentIndices, depth) => {
      if (!resolvables || typeof resolvables !== 'object') return;

      // Check if this is the leaf level (array of listItem objects)
      const isLeafLevel =
        Array.isArray(resolvables) &&
        resolvables.length > 0 &&
        resolvables[0] &&
        typeof resolvables[0] === 'object' &&
        ('listItem' in resolvables[0] || 'cardData' in resolvables[0] || 'rowData' in resolvables[0]);

      if (isLeafLevel) {
        // At the leaf level of nested ListView traversal — resolvables is an array of
        // per-row { listItem } objects. Now resolve the expression for each row, with
        // row-scoped components so that {{components.checkbox1.value}} returns the
        // row-specific value, not the full per-row array.

        // For lazy parents (eg. Table expandable rows),
        // only resolve index 0 (template) + any currently needed rows.
        // Remaining rows are resolved on-demand.
        const { isLazyResolvableParent, getLazyRowIndices } = get();
        const isLazy = isLazyResolvableParent(innermostListview, moduleId);
        const indicesToResolve = isLazy
          ? getLazyRowIndices(innermostListview, moduleId, true)
          : Array.from({ length: resolvables.length }, (_, i) => i);

        const { scopeCtx, scopedState } = buildRowScopedState({
          get,
          listviewId: innermostListview,
          moduleId,
        });

        for (const i of indicesToResolve) {
          if (i >= resolvables.length) continue;
          const fullIndices = [...currentIndices, i];
          if (scopeCtx) updateRowScope(scopeCtx, i);
          const resolvedValue = shouldResolve
            ? resolveDynamicValues(unResolvedValue, scopedState, resolvables[i] || {}, false, [])
            : value;
          setResolvedComponentByProperty(componentId, paramType, property, resolvedValue, fullIndices, moduleId);
        }
      } else if (Array.isArray(resolvables)) {
        // Array but not leaf level - iterate through
        for (let i = 0; i < resolvables.length; i++) {
          iterateNestedIndices(resolvables[i], [...currentIndices, i], depth + 1);
        }
      } else {
        // Object keyed by parent indices - iterate through keys
        const keys = Object.keys(resolvables);
        for (const key of keys) {
          const idx = parseInt(key, 10);
          if (!isNaN(idx)) {
            iterateNestedIndices(resolvables[key], [...currentIndices, idx], depth + 1);
          }
        }
      }
    };

    iterateNestedIndices(baseCustomResolvables, [], 0);
  },

  validateWidget: ({
    validationObject,
    widgetValue,
    customResolveObjects,
    componentType,
    nearestListviewId,
    rowIndex,
    moduleId = 'canvas',
  }) => {
    let isValid = true;
    let validationError = null;

    // For widgets inside a ListView, `components.<sibling>.value` resolves through
    // a flat exposedValues map where `components.<sibling>` is the per-row array.
    // Mirror setAllValueToComponent's row-scope overlay so validation expressions
    // see the current row's values instead of the array.
    const resolveValue = buildRowScopedResolver({
      get,
      nearestListviewId,
      rowIndex,
      moduleId,
      customResolveObjects,
    });

    const regex = validationObject?.regex?.value ?? validationObject?.regex;
    const minLength = validationObject?.minLength?.value ?? validationObject?.minLength;
    const maxLength = validationObject?.maxLength?.value ?? validationObject?.maxLength;
    const minValue = validationObject?.minValue?.value ?? validationObject?.minValue;
    const maxValue = validationObject?.maxValue?.value ?? validationObject?.maxValue;
    const customRule = validationObject?.customRule?.value ?? validationObject?.customRule;
    const mandatory = validationObject?.mandatory?.value ?? validationObject?.mandatory;
    let validationRegex = resolveValue(regex) ?? '';
    validationRegex = typeof validationRegex === 'string' ? validationRegex : '';

    if (componentType === 'EmailInput' && widgetValue) {
      // Dots and hyphens separate parts rather than being legal anywhere inside them: the
      // local part is dot-joined chunks, and each domain label must begin and end
      // alphanumeric. The previous pattern kept `.` and `-` inside one character class per
      // side, so an edge dot or hyphen passed — `.user@`, `user.@`, `@.example`,
      // `@-example`, `@example-.`. Splitting on the separators also makes the old
      // `(?!.*\.\.)` lookahead redundant, since no part can be empty.
      const validationRegex =
        '^[a-zA-Z0-9_%+-]+(?:\\.[a-zA-Z0-9_%+-]+)*@(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\\.)+[a-zA-Z]{2,}$';
      const emailRegex = new RegExp(validationRegex);
      if (!emailRegex.test(widgetValue)) {
        return {
          isValid: false,
          validationError: 'Input should be a valid email',
        };
      }
    }

    if (validationRegex && validationRegex.trim() !== '') {
      try {
        const re = new RegExp(validationRegex, 'g');
        if (!re.test(widgetValue)) {
          return {
            isValid: false,
            validationError: 'The input should match pattern',
          };
        }
      } catch (err) {
        // Invalid/faulty regex pattern (eg, unterminated `[123123`). Surface it as a
        // validation message instead of letting the SyntaxError crash the widget render.
        return {
          isValid: false,
          validationError: 'Invalid regex pattern',
        };
      }
    }

    const resolvedMinLength = resolveValue(minLength) || 0;
    if ((widgetValue || '').length < parseInt(resolvedMinLength)) {
      return {
        isValid: false,
        validationError: `Minimum ${resolvedMinLength} characters is needed`,
      };
    }

    const resolvedMaxLength = resolveValue(maxLength) || undefined;
    if (resolvedMaxLength !== undefined) {
      if ((widgetValue || '').length > parseInt(resolvedMaxLength)) {
        return {
          isValid: false,
          validationError: `Maximum ${resolvedMaxLength} characters is allowed`,
        };
      }
    }

    const resolvedMinValue = resolveValue(minValue) || undefined;
    if (resolvedMinValue !== undefined) {
      if (widgetValue === undefined || widgetValue < parseFloat(resolvedMinValue)) {
        return {
          isValid: false,
          validationError: `Minimum value is ${resolvedMinValue}`,
        };
      }
    }

    const resolvedMaxValue = resolveValue(maxValue) || undefined;
    if (resolvedMaxValue !== undefined) {
      if (widgetValue === undefined || widgetValue > parseFloat(resolvedMaxValue)) {
        return {
          isValid: false,
          validationError: `Maximum value is ${resolvedMaxValue}`,
        };
      }
    }

    const resolvedCustomRule = resolveValue(customRule) || false;
    if (typeof resolvedCustomRule === 'string' && resolvedCustomRule !== '') {
      return { isValid: false, validationError: resolvedCustomRule };
    }

    const resolvedMandatory = resolveValue(mandatory) || false;
    // Option widgets may use `false` as a legitimate configured value. DropdownV2 also distinguishes
    // an explicitly selected empty-string option from its `null` clear state.
    const optionValueWidgets = ['DropdownV2', 'MultiselectV2', 'Cascader', 'RadioButtonV2'];
    const isLegitimateFalsyOptionValue =
      (widgetValue === false && optionValueWidgets.includes(componentType)) ||
      (widgetValue === '' && componentType === 'DropdownV2');
    // Widgets where 0 is the ABSENCE of a value rather than a value.
    // A NumberInput at 0 is answered; a StarRating at 0 is unrated.
    const zeroMeansEmptyWidgets = ['StarRating'];

    const isEmpty = Array.isArray(widgetValue)
      ? widgetValue.length === 0
      : (!widgetValue && widgetValue !== 0 && !isLegitimateFalsyOptionValue) ||
        (widgetValue === 0 && zeroMeansEmptyWidgets.includes(componentType));

    if (resolvedMandatory == true && isEmpty) {
      return {
        isValid: false,
        validationError: `Field cannot be empty`,
      };
    }

    // Selection count validations (for array-based widgets like TreeSelect, Multiselect)
    if (Array.isArray(widgetValue)) {
      const minSelection = validationObject?.minSelection?.value ?? validationObject?.minSelection;
      const maxSelection = validationObject?.maxSelection?.value ?? validationObject?.maxSelection;

      const resolvedMinSelection = parseInt(resolveValue(minSelection)) || 0;
      if (resolvedMinSelection > 0 && widgetValue.length < resolvedMinSelection) {
        return {
          isValid: false,
          validationError: `Minimum ${resolvedMinSelection} selections required`,
        };
      }

      const resolvedMaxSelection = parseInt(resolveValue(maxSelection)) || 0;
      if (resolvedMaxSelection > 0 && widgetValue.length > resolvedMaxSelection) {
        return {
          isValid: false,
          validationError: `Maximum ${resolvedMaxSelection} selections allowed`,
        };
      }
    }

    return {
      isValid,
      validationError,
    };
  },

  validateDates: ({
    validationObject,
    widgetValue,
    customResolveObjects,
    nearestListviewId,
    rowIndex,
    moduleId = 'canvas',
  }) => {
    let isValid = true;
    let validationError = null;
    const resolveValue = buildRowScopedResolver({
      get,
      nearestListviewId,
      rowIndex,
      moduleId,
      customResolveObjects,
    });
    const validationDateFormat = validationObject?.dateFormat?.value || 'MM/DD/YYYY';
    const validationTimeFormat = validationObject?.timeFormat?.value || 'HH:mm';
    const customRule = validationObject?.customRule?.value;
    const parsedDateFormat = validationObject?.parseDateFormat?.value;
    const isTwentyFourHrFormatEnabled = validationObject?.isTwentyFourHrFormatEnabled?.value ?? false;
    const isDateSelectionEnabled = validationObject?.isDateSelectionEnabled?.value ?? true;
    const _widgetDateValue = moment(widgetValue, parsedDateFormat);
    const _widgetTimeValue = moment(
      widgetValue,
      getDateTimeFormat(parsedDateFormat, true, isTwentyFourHrFormatEnabled, isDateSelectionEnabled)
    ).format(validationTimeFormat);

    const resolvedMinDate = resolveValue(validationObject?.minDate?.value) || undefined;
    const resolvedMaxDate = resolveValue(validationObject?.maxDate?.value) || undefined;
    const resolvedMinTime = resolveValue(validationObject?.minTime?.value) || undefined;
    const resolvedMaxTime = resolveValue(validationObject?.maxTime?.value) || undefined;

    // Minimum date validation
    if (resolvedMinDate !== undefined && moment(resolvedMinDate).isValid()) {
      if (!moment(resolvedMinDate, validationDateFormat).isBefore(moment(_widgetDateValue, validationDateFormat))) {
        return {
          isValid: false,
          validationError: `Minimum date is ${resolvedMinDate}`,
        };
      }
    }

    // Maximum date validation
    if (resolvedMaxDate !== undefined && moment(resolvedMaxDate).isValid()) {
      if (!moment(resolvedMaxDate, validationDateFormat).isAfter(moment(_widgetDateValue, validationDateFormat))) {
        return {
          isValid: false,
          validationError: `Maximum date is ${resolvedMaxDate}`,
        };
      }
    }

    // Minimum time validation
    if (resolvedMinTime !== undefined && moment(resolvedMinTime, validationTimeFormat, true).isValid()) {
      if (!moment(resolvedMinTime, validationTimeFormat).isBefore(moment(_widgetTimeValue, validationTimeFormat))) {
        return {
          isValid: false,
          validationError: `Minimum time is ${resolvedMinTime}`,
        };
      }
    }

    // Maximum time validation
    if (resolvedMaxTime !== undefined && moment(resolvedMaxTime, validationTimeFormat, true).isValid()) {
      if (!moment(resolvedMaxTime, validationTimeFormat).isAfter(moment(_widgetTimeValue, validationTimeFormat))) {
        return {
          isValid: false,
          validationError: `Maximum time is ${resolvedMaxTime}`,
        };
      }
    }

    //Custom rule validation
    const resolvedCustomRule = resolveValue(customRule) || false;
    if (typeof resolvedCustomRule === 'string' && resolvedCustomRule !== '') {
      return { isValid: false, validationError: resolvedCustomRule };
    }
    return {
      isValid,
      validationError,
    };
  },

  // This function checks whether the property value is an array or not and then resolves the value accordingly
  // Cases like Table column, Dropdown options, etc.
  checkValueAndResolve: (
    componentId,
    paramType,
    property,
    value,
    component,
    resolvedComponentValues,
    updatePassedValue = true,
    moduleId,
    preClonedValue
  ) => {
    const { updateResolvedValues, generateDependencyGraphForRefs, checkValueAndResolve } = get();
    if (Array.isArray(value)) {
      // Nested calls receive the parent's clone of this subtree, so cloning again would repeat per level
      const updatedPropertyValue = preClonedValue ?? cloneDeep(value);
      value.forEach((val, index) => {
        //This code assumes that the array always consists of objects the else condition is to handle the case when the value is an array of strings/numbers
        if (val && typeof val === 'object') {
          Object.entries(val).forEach(([key, keyValue]) => {
            const propertyWithArrayValue = `${property}[${index}].${key}`;
            // Nested arrays of objects (eg. Navigation group children) carry their own dynamic values
            if (Array.isArray(keyValue) && hasObjectEntry(keyValue) && hasDynamicValue(keyValue)) {
              const { updatedValue } = checkValueAndResolve(
                componentId,
                paramType,
                propertyWithArrayValue,
                keyValue,
                component,
                resolvedComponentValues,
                updatePassedValue,
                moduleId,
                updatedPropertyValue[index][key]
              );
              lodashSet(updatedPropertyValue, [index, key], updatedValue);
              return;
            }
            const keys = [key];
            if (keyValue?.value) {
              keys.push('value');
            }
            const { allRefs, unResolvedValue, updatedValue } = updateResolvedValues(
              componentId,
              paramType,
              propertyWithArrayValue,
              keyValue?.value ?? keyValue,
              component,
              resolvedComponentValues,
              updatePassedValue,
              moduleId
            );
            lodashSet(updatedPropertyValue, [index, ...keys], updatedValue);
            if (allRefs.length) {
              generateDependencyGraphForRefs(
                allRefs,
                componentId,
                paramType,
                propertyWithArrayValue,
                unResolvedValue,
                false,
                moduleId
              );
            }
          });
        } else {
          const propertyWithArrayValue = `${property}[${index}]`;
          const { allRefs, unResolvedValue, updatedValue } = updateResolvedValues(
            componentId,
            paramType,
            propertyWithArrayValue,
            val,
            component,
            resolvedComponentValues,
            updatePassedValue,
            moduleId
          );
          updatedPropertyValue[index] = updatedValue;
          if (allRefs.length) {
            generateDependencyGraphForRefs(
              allRefs,
              componentId,
              paramType,
              propertyWithArrayValue,
              unResolvedValue,
              false,
              moduleId
            );
          }
        }
      });
      return { updatedValue: updatedPropertyValue };
    } else {
      const { allRefs, unResolvedValue, updatedValue } = updateResolvedValues(
        componentId,
        paramType,
        property,
        value,
        component,
        resolvedComponentValues,
        updatePassedValue,
        moduleId
      );
      if (allRefs.length) {
        generateDependencyGraphForRefs(allRefs, componentId, paramType, property, unResolvedValue, false, moduleId);
      }
      return { allRefs, unResolvedValue, updatedValue };
    }
  },

  updateDependencyGraphAndResolvedValues: (
    moduleId,
    componentId,
    component,
    componentType,
    resolvedComponentValues = {},
    paramType
  ) => {
    const { checkValueAndResolve, updateResolvedValues } = get();
    if (component.definition[paramType] === undefined) return;
    Object.entries(component.definition[paramType]).forEach(([property, value]) => {
      if (!value?.skipResolve) {
        checkValueAndResolve(
          componentId,
          paramType,
          property,
          value?.value,
          component,
          resolvedComponentValues,
          true,
          moduleId
        );
      } else {
        // Stored as-is, but per row like any plain value, so a component inside a ListView still gets it
        updateResolvedValues(
          componentId,
          paramType,
          property,
          value?.value,
          component,
          resolvedComponentValues,
          true,
          moduleId,
          true
        );
      }
    });
  },

  addToDependencyGraph: (moduleId = 'canvas', componentId, component) => {
    const { updateDependencyGraphAndResolvedValues, getResolvedComponent } = get();
    //TODO: Replace with object of component types
    let resolvedComponentValues = {
      [componentId]: deepClone(getResolvedComponent(componentId, null, moduleId) ?? {}),
    };
    const componentType = componentTypes.find((comp) => component.component === comp.component);
    ['properties', 'general', 'generalStyles', 'others', 'styles', 'validation'].forEach((key) => {
      updateDependencyGraphAndResolvedValues(
        moduleId,
        componentId,
        component,
        componentType,
        resolvedComponentValues,
        key
      );
    });
    return resolvedComponentValues[componentId];
  },

  initDependencyGraph: (moduleId) => {
    // Cancel any pending rerun timers from the previous page/context
    clearAllQueryRerunTimers();

    const {
      getCurrentPageComponents,
      addToDependencyGraph,
      setResolvedComponents,
      resolveOthers,
      startDependencyBatch,
      flushDependencyBatch,
      registerQueryDependencies,
      initVariableDefinitions,
      refreshExpressionVariables,
    } = get();
    const components = getCurrentPageComponents(moduleId);

    // Declared variables first, so components resolve against their values.
    const seededVariableKeys = initVariableDefinitions(moduleId);

    // Pre-populate default exposed values for all components in a single store write.
    // This prevents 600+ individual set() calls during component mount in RenderWidget
    // (setDefaultExposedValues will early-return since values already exist).
    set(
      (state) => {
        Object.entries(components).forEach(([componentId, component]) => {
          const componentType = component.component.component;
          const parentId = component.component.parent;

          const existing = state.resolvedStore.modules[moduleId].exposedValues.components[componentId];
          if (existing && Object.keys(existing).length > 0) return;

          const compDef = componentTypeDefinitionMap[componentType];
          if (!compDef) return;

          // Skip components with a Listview ancestor — they use per-row array storage at runtime
          // and cannot be pre-populated flat. Form children without a Listview ancestor can be
          // pre-populated here, eliminating their individual set() calls at mount time.
          if (parentId) {
            let cur = components[parentId];
            while (cur) {
              if (ROW_SCOPED_WIDGET_TYPES.includes(cur.component.component)) return;
              cur = components[cur.component.parent];
            }
          }

          const exposedVariables = compDef.exposedVariables || {};
          state.resolvedStore.modules[moduleId].exposedValues.components[componentId] = {
            ...exposedVariables,
            id: componentId,
          };
        });
      },
      false,
      'batchSetDefaultExposedValues'
    );

    //TODO: Replace with object of component types
    let resolvedComponentValues = {};

    startDependencyBatch();
    Object.entries(components).forEach(([componentId, component]) => {
      resolvedComponentValues[componentId] = addToDependencyGraph(moduleId, componentId, component.component);
    });
    flushDependencyBatch();

    setResolvedComponents(resolvedComponentValues, moduleId);
    resolveOthers(moduleId);
    refreshExpressionVariables(seededVariableKeys, moduleId);

    // Register query option dependencies for queries with runOnDependencyChange enabled
    const queries = get().dataQuery?.queries?.modules?.[moduleId] || [];
    queries.forEach((query) => {
      if (query.options?.runOnDependencyChange) {
        registerQueryDependencies(query.id, query.name, query.kind, query.options, moduleId);
      }
    });
  },

  registerQueryDependencies: (queryId, queryName, kind, options, moduleId = 'canvas') => {
    // RunJS/RunPy do not support dependency-triggered re-runs
    if (kind === 'runjs' || kind === 'runpy') return;

    const { addDependency } = get();
    const optionsPath = `queries.${queryId}.__options__`;

    // Clean up existing __options__ node and all its edges
    const depGraph = get().dependencyGraph.modules[moduleId]?.graph;
    if (depGraph && depGraph.hasNode(optionsPath)) {
      set(
        (state) => {
          state.dependencyGraph.modules[moduleId].graph.removeLeafNode(optionsPath);
          return { ...state };
        },
        false,
        'clearQueryOptionsDeps'
      );
    }

    // Extract all {{}} refs from the query's active options
    const refs = extractQueryReferences(kind, options);
    if (!refs.length) return;

    const componentNameIdMapping = get().modules[moduleId].componentNameIdMapping;
    const queryNameIdMapping = get().modules[moduleId].queryNameIdMapping;

    refs.forEach((ref) => {
      const { allRefs } = extractAndReplaceReferencesFromString(ref, componentNameIdMapping, queryNameIdMapping);
      allRefs.forEach(({ entityType, entityNameOrId, entityKey }) => {
        const sourcePath = entityNameOrId
          ? `${entityType}.${entityNameOrId}.${entityKey}`
          : `${entityType}.${entityKey}`;
        addDependency(sourcePath, optionsPath, { queryId, queryName }, moduleId);
      });
    });
  },

  //It can be extended if any of the fx needs to be resolved dynamically outside components
  getOtherFieldsToBeResolved: (moduleId) => {
    return {
      canvasBackgroundColor: get().globalSettings.backgroundFxQuery,
      isPagesSidebarHidden: get().pageSettings?.definition?.properties?.disableMenu?.value,
      pages: get().modules[moduleId].pages.reduce((accumulator, currentObject) => {
        if (currentObject && currentObject.id) {
          accumulator[currentObject.id] = { hidden: currentObject.hidden };
        }
        return accumulator;
      }, {}),
    };
  },

  // TODO: This function is used to resolve the page hidden value, needs to be refactored to use the same logic as resolveOthers
  resolvePageHiddenValue: (moduleId, isUpdate = false, pageId, item) => {
    const { getAllExposedValues, generateDependencyGraphForRefs } = get();
    let resolvedValue = item;
    if (typeof item === 'string' && item?.includes('{{') && item?.includes('}}')) {
      const { allRefs, valueWithBrackets } = extractAndReplaceReferencesFromString(
        item,
        get().modules[moduleId].componentNameIdMapping,
        get().modules[moduleId].queryNameIdMapping
      );
      resolvedValue = resolveDynamicValues(valueWithBrackets, getAllExposedValues(moduleId), {}, false, []);
      generateDependencyGraphForRefs(
        allRefs,
        `pages.${pageId}.hidden`,
        undefined,
        undefined,
        valueWithBrackets,
        isUpdate,
        moduleId
      );
    }
    set(
      (state) => {
        state.resolvedStore.modules[moduleId].others.pages[pageId] = {
          hidden: resolvedValue,
        };
      },
      false,
      'resolvePageHiddenValue'
    );
  },

  resolveOthers: (moduleId, isUpdate = false, otherObj) => {
    const {
      getOtherFieldsToBeResolved,
      getAllExposedValues,
      generateDependencyGraphForRefs,
      setResolvedValueForOthers,
    } = get();
    const items = otherObj || getOtherFieldsToBeResolved(moduleId);
    const resolvedValues = {};
    Object.entries(items).forEach(([key, item]) => {
      if (key === 'pages') {
        Object.entries(item).forEach(([pageId, page]) => {
          const { hidden = null } = page;
          if (!resolvedValues[key]) {
            resolvedValues[key] = {};
          }

          if (typeof hidden?.value === 'string' && hidden?.value?.includes('{{') && hidden?.value?.includes('}}')) {
            const { allRefs, valueWithBrackets } = extractAndReplaceReferencesFromString(
              hidden.value,
              get().modules[moduleId].componentNameIdMapping,
              get().modules[moduleId].queryNameIdMapping
            );

            const resolvedValue = resolveDynamicValues(valueWithBrackets, getAllExposedValues(moduleId), {}, false, []);
            resolvedValues[key][pageId] = { hidden: resolvedValue };
            generateDependencyGraphForRefs(
              allRefs,
              `pages.${pageId}.hidden`,
              undefined,
              undefined,
              valueWithBrackets,
              isUpdate,
              moduleId
            );
          } else {
            resolvedValues[key][pageId] = { hidden };
          }
        });
      } else if (typeof item === 'string' && item?.includes('{{') && item?.includes('}}')) {
        const { allRefs, valueWithBrackets } = extractAndReplaceReferencesFromString(
          item,
          get().modules[moduleId].componentNameIdMapping,
          get().modules[moduleId].queryNameIdMapping
        );
        const resolvedValue = resolveDynamicValues(valueWithBrackets, getAllExposedValues(moduleId), {}, false, []);
        resolvedValues[key] = resolvedValue;
        generateDependencyGraphForRefs(allRefs, key, undefined, undefined, valueWithBrackets, isUpdate, moduleId);
      } else {
        resolvedValues[key] = item;
      }
    });
    setResolvedValueForOthers(resolvedValues, moduleId);
  },
  // `currentComponent` (the widget's component, with its definition) lets a component pack's widget be checked as the
  // ToolJet widget it stands for (its manifest role), as a pack widget's slots are.
  canAddToParent: (parentId, currentWidget, moduleId = 'canvas', currentComponent) => {
    const { getComponentTypeFromId, getComponentDefinition, getBaseParentId } = get();
    const transformedParentId = parentId?.length > 36 ? parentId.slice(0, 36) : parentId;
    let parentType = getComponentTypeFromId(transformedParentId, moduleId);
    const parentWidget =
      packSlotRestrictionType(getComponentDefinition(transformedParentId, moduleId)?.component) ??
      getParentWidgetFromId(parentType, parentId);
    const parentSlotType = parentId ? parentId.split('-').pop() : undefined;
    const restrictedWidgets = [
      ...(RESTRICTED_WIDGETS_CONFIG?.[parentWidget] || []),
      ...(['header', 'footer'].includes(parentSlotType) ? RESTRICTED_WIDGET_SLOTS_CONFIG : []),
    ];
    const restrictedType = (currentComponent && restrictedTypeOf(currentComponent)) || currentWidget;
    const isParentChangeAllowed = !restrictedWidgets.includes(restrictedType);
    if (!isParentChangeAllowed) {
      toast.error(
        `${restrictedType} is not compatible as a child component of ${getDropTargetLabel(parentWidget, parentSlotType)}`
      );
      return false;
    }

    // Check nesting depth restrictions from NESTING_LEVEL_LIMITS (e.g., Listview: 2, Table: 3)
    const nestingLimit = NESTING_LEVEL_LIMITS[currentWidget];
    if (nestingLimit) {
      let currentParentId = parentId;
      let count = 0;
      const visited = new Set();
      while (currentParentId) {
        const baseId = getBaseParentId?.(currentParentId) || currentParentId;
        if (visited.has(baseId)) break;
        visited.add(baseId);
        const parentDef = getComponentDefinition(baseId, moduleId);
        if (parentDef?.component?.component === currentWidget) {
          count++;
          if (count >= nestingLimit) {
            toast.error(`${currentWidget} nesting is limited to ${nestingLimit} levels`);
            return false;
          }
        }
        currentParentId = parentDef?.component?.parent;
      }
    }

    return true;
  },
  addComponentToCurrentPage: (
    componentDefinitions,
    moduleId = 'canvas',
    { skipUndoRedo = false, saveAfterAction = true, skipFormUpdate = false } = {}
  ) => {
    const {
      saveComponentChanges,
      withUndoRedo,
      updateComponentDependencyGraph,
      getCurrentPageComponents,
      canAddToParent,
      getComponentNameFromId,
      deleteComponentNameIdMapping,
      checkIfParentIsFormAndAddField,
      buildComponentDefinition,
      getCurrentPageId,
      getComponentDefinition,
    } = get();
    const currentPageId = getCurrentPageId(moduleId);
    // This is made into a promise to wait for the saveComponentChanges to complete so that the caller can await it
    return new Promise((resolve) => {
      if (
        canAddToParent(
          componentDefinitions[0].component.parent,
          componentDefinitions[0].component.component,
          moduleId,
          componentDefinitions[0].component
        ) === false
      ) {
        resolve(false);
        return;
      }
      const newComponents = buildComponentDefinition(componentDefinitions, moduleId);

      const diff = newComponents.reduce((acc, newComponent) => {
        acc[newComponent.id] = {
          name: newComponent.name,
          layouts: newComponent.layouts,
          type: newComponent.component.component,
          ...newComponent.component.definition,
          parent: newComponent.component.parent,
        };
        return acc;
      }, {});
      const flexChildOrderUpdates = {};
      // The names the ids had before this add (a cut pasted again reuses its id), read before the write replaces them.
      const oldNames = newComponents.map((newComponent) => getComponentNameFromId(newComponent.id, moduleId));

      // One store write for all of them: a duplicate or paste of a container with children is one undo step.
      set(
        withUndoRedo((state) => {
          const page = state.modules[moduleId].pages.find((page) => page.id === currentPageId);
          newComponents.forEach((newComponent) => {
            const parentId = newComponent.component.parent || 'canvas';
            if (!state.containerChildrenMapping[parentId]) {
              state.containerChildrenMapping[parentId] = [];
            }
            if (!state.containerChildrenMapping[parentId].includes(newComponent.id)) {
              state.containerChildrenMapping[parentId].push(newComponent.id);
            }
            page.components[newComponent.id] = newComponent;
            get().addFlexContainerChildOrderToDraft({
              state,
              page,
              parentId,
              childId: newComponent.id,
              flexChildOrderUpdates,
            });
          });
        }, skipUndoRedo),
        false,
        'addComponentToCurrentPage'
      );

      newComponents.forEach((newComponent, index) => {
        // Have added this condition to delete the oldName from the mapping if it exists due to cut pasting multiple times
        const oldName = oldNames[index];
        if (oldName) {
          deleteComponentNameIdMapping(oldName, moduleId);
        }
        updateComponentDependencyGraph(moduleId, newComponent);

        // For ListView, initialize customResolvables immediately after processing
        // so that child components processed later can access them
        if (newComponent.component.component === 'Listview') {
          const { getResolvedComponent, updateCustomResolvables, getBaseParentId, getComponentDefinition } = get();
          const resolvedComponent = getResolvedComponent(newComponent.id, null, moduleId);
          const data = resolvedComponent?.properties?.data;
          if (Array.isArray(data) && data.length > 0) {
            // Build parentIndices for each row-scoped ancestor (outer-most first)
            const parentIndices = [];
            const componentParentId = newComponent.component.parent;
            if (componentParentId) {
              let ancestorId = componentParentId;
              const ancestorVisited = new Set();
              while (ancestorId) {
                const baseAncestorId = getBaseParentId(ancestorId);
                if (ancestorVisited.has(baseAncestorId)) break;
                ancestorVisited.add(baseAncestorId);
                const ancestorDef = getComponentDefinition(baseAncestorId, moduleId);
                if (isRowScopedParent(ancestorDef?.component?.component, ancestorId, baseAncestorId)) {
                  parentIndices.unshift(0);
                }
                ancestorId = ancestorDef?.component?.parent;
              }
            }
            const listItems = data.map((listItem) => ({ listItem }));
            updateCustomResolvables(newComponent.id, listItems, 'listItem', moduleId, parentIndices);
          }
        }

        const parentId = newComponent.component.parent || 'canvas';
        // Check if parent is a Form and add the component to form fields if needed
        !skipFormUpdate && checkIfParentIsFormAndAddField(newComponent.id, newComponent, parentId, moduleId);
      });

      if (!skipFormUpdate) {
        const selectedComponents = findHighestLevelofSelection(newComponents);
        get().setSelectedComponents(selectedComponents.map((component) => component.id));
      }

      if (saveAfterAction) {
        const flexParentUpdateDiff = Object.entries(flexChildOrderUpdates).reduce((acc, [componentId, childOrder]) => {
          const component = getComponentDefinition(componentId, moduleId)?.component;
          if (component) acc[componentId] = get().buildFlexChildOrderComponentDiff(component, childOrder);
          return acc;
        }, {});

        const savePromise =
          Object.keys(flexParentUpdateDiff).length > 0
            ? saveComponentChanges(
                {
                  create: {
                    diff,
                    pageId: currentPageId,
                  },
                  update: {
                    diff: flexParentUpdateDiff,
                  },
                },
                'components/batch',
                'update',
                moduleId
              )
            : saveComponentChanges(diff, 'components', 'create', moduleId);

        savePromise
          .then(() => {
            resolve(); // Resolve the promise after all operations are complete
          })
          .catch((error) => {
            toast.error('App could not be saved.');
            console.error('Error saving component changes:', error);
          });
        get().multiplayer.broadcastUpdates(newComponents, 'components', 'create');
      }
      if (skipFormUpdate) resolve(diff);
    });
  },

  deleteComponents: (
    selected,
    moduleId = 'canvas',
    { skipUndoRedo = false, saveAfterAction = true, isCut = false, skipFormUpdate = false, isModuleEditor = false } = {}
  ) => {
    const {
      saveComponentChanges,
      getCurrentPageComponents,
      withUndoRedo,
      selectedComponents,
      deleteComponentNameIdMapping,
      removeNode,
      updateDependencyValues,
      checkIfParentIsFormAndDeleteField,
      getCurrentPageId,
      checkIfComponentIsModule,
      clearModuleFromStore,
      getShouldFreeze,
      performBatchComponentOperations,
      getComponentDefinition,
      getCurrentPageIndex,
    } = get();
    const isAppBeingEditedByAI = get().ai?.isLoading ?? false;
    const shouldFreeze = getShouldFreeze(isAppBeingEditedByAI, isModuleEditor);
    const currentPageId = getCurrentPageId(moduleId);
    const appEvents = get().eventsSlice.getModuleEvents(moduleId);
    const componentNames = [];
    const componentIds = [];
    const _selectedComponents = selected?.length ? selected : selectedComponents;
    if (!_selectedComponents.length || shouldFreeze) return;

    const toDeleteComponents = [];
    const toDeleteEvents = [];
    const flexChildOrderUpdates = {};
    const allComponents = getCurrentPageComponents(moduleId);
    const affectedFormIds = new Set(); // Track which Forms need their fields updated
    // {id, keys}[] for deleted components, so dependents can be notified after the delete below commits.
    const pendingDependencyUpdates = [];

    const findAllChildComponents = (componentId) => {
      if (!toDeleteComponents.includes(componentId)) {
        toDeleteComponents.push(componentId);

        // Find the children of this component
        const children = getAllChildComponents(allComponents, componentId).map((child) => child.id);
        if (children.length > 0) {
          // Recursively find children of children
          children.forEach((child) => {
            findAllChildComponents(child);
          });
        }
      }
    };

    _selectedComponents.forEach((componentId) => {
      // Update form fields locally but skip the API call - we'll batch it
      if (!skipFormUpdate) {
        const formId = checkIfParentIsFormAndDeleteField(componentId, moduleId, false, {
          skipSave: saveAfterAction,
        });
        if (formId) {
          affectedFormIds.add(formId);
        }
      }
      findAllChildComponents(componentId);
    });

    // The widgets a deleted grown widget was pushing stay where they are drawn (dynamicHeight/dropPlan.js, D4): only
    // their saved top changes, in this same undo step, as a move does.
    const layoutKey = get().currentLayout;
    const keepInPlace = keepInPlaceOnDelete(get(), { moduleId, ids: toDeleteComponents });
    const keepInPlaceDiff = Object.fromEntries(
      Object.entries(keepInPlace).map(([id, top]) => [id, { layouts: { [layoutKey]: { top } } }])
    );

    set(
      withUndoRedo((state) => {
        const page = state.modules?.[moduleId]?.pages.find((page) => page.id === currentPageId);
        const resolvedComponents = state.resolvedStore.modules?.[moduleId]?.components;
        const componentsExposedValues = state.resolvedStore.modules?.[moduleId]?.exposedValues.components;
        toDeleteComponents.forEach((id) => {
          // Remove from containerChildrenMapping
          Object.keys(state.containerChildrenMapping).forEach((containerId) => {
            state.containerChildrenMapping[containerId] = state.containerChildrenMapping[containerId].filter(
              (componentId) => {
                return componentId !== id;
              }
            );
          });

          get().removeDeletedComponentFromFlexChildOrdersInDraft({
            page,
            childId: id,
            toDeleteComponents,
            flexChildOrderUpdates,
          });

          if (checkIfComponentIsModule(id, moduleId)) {
            clearModuleFromStore(id);
          }

          // Remove the container itself if it's a container
          if (state.containerChildrenMapping[id]) {
            delete state.containerChildrenMapping[id];
          }
          if (state.containerChildrenMapping?.[moduleId]?.includes(id)) {
            state.containerChildrenMapping[moduleId] = state.containerChildrenMapping[moduleId].filter(
              (wid) => wid !== id
            );
          }
          componentNames.push(page.components[id]?.component?.name);
          componentIds.push(id);
          const eventsToRemove = appEvents.filter((event) => event.sourceId === id).map((event) => event.id);
          toDeleteEvents.push(...eventsToRemove);
          pendingDependencyUpdates.push({ id, keys: Object.keys(componentsExposedValues[id] || {}) });
          delete page.components[id]; // Remove the component from the page
          delete resolvedComponents[id]; // Remove the component from the resolved store
          delete componentsExposedValues[id]; // Remove the component from the exposed values
          if (!skipFormUpdate) {
            get().clearSelectedComponents();
          }
          state.showWidgetDeleteConfirmation = false; // Set it to false always
          state.widgetDeleteConfirmationTargets = null;
        });

        const filteredEvents = appEvents.filter((event) => !toDeleteEvents.includes(event.id));
        state.eventsSlice.module[moduleId].events = filteredEvents;

        // The whole layout is replaced: undo replays a layout patch as a whole layout.
        const positionedAt = new Date().toISOString();
        Object.entries(keepInPlace).forEach(([componentId, top]) => {
          const component = page.components[componentId];
          const layout = component?.layouts?.[layoutKey];
          if (layout) component.layouts[layoutKey] = { ...layout, top, updatedAt: positionedAt };
        });
      }, skipUndoRedo),
      false,
      'deleteComponents'
    );

    // Run as top-level calls, not nested in the set() above — a set() called
    // from inside another set()'s producer gets clobbered when the outer one
    // commits. Update dependents before removeNode strips their graph edges.
    pendingDependencyUpdates.forEach(({ id, keys }) => {
      keys.forEach((key) => updateDependencyValues(`components.${id}.${key}`, moduleId, [], toDeleteComponents));
      removeNode(`components.${id}`, moduleId);
    });

    // Handle save after state update
    if (saveAfterAction) {
      const showToast = () => {
        if (!isCut) {
          const platform = navigator?.userAgentData?.platform || navigator?.platform || 'unknown';
          const isMac = platform.toLowerCase().indexOf('mac') > -1;
          const deleteMsg =
            toDeleteComponents.length && toDeleteComponents.length > 1
              ? `Selected components deleted! ${isMac ? '(⌘ + Z to undo)' : '(Ctrl + Z to undo)'}`
              : `Component deleted! ${isMac ? '(⌘ + Z to undo)' : '(Ctrl + Z to undo)'}`;
          toast(deleteMsg, {
            icon: '🗑️',
          });
        }
      };

      const flexParentUpdateDiff = Object.entries(flexChildOrderUpdates).reduce((acc, [componentId, childOrder]) => {
        const component = getComponentDefinition(componentId, moduleId)?.component;
        if (component) acc[componentId] = get().buildFlexChildOrderComponentDiff(component, childOrder);
        return acc;
      }, {});

      // If Forms were affected, use batch operation to combine delete + form update
      if (affectedFormIds.size > 0 || Object.keys(flexParentUpdateDiff).length > 0) {
        // Build the form update diff
        const currentPageIndex = getCurrentPageIndex(moduleId);
        let formUpdateDiff = { ...flexParentUpdateDiff };
        affectedFormIds.forEach((formId) => {
          const formComponent = get().modules[moduleId].pages[currentPageIndex].components[formId]?.component;
          if (formComponent) {
            const { events, exposedVariables, ...filteredDefinition } = formComponent.definition || {};
            formUpdateDiff[formId] = {
              component: {
                ...formComponent,
                definition: filteredDefinition,
              },
            };
          }
        });

        performBatchComponentOperations(
          {
            updated: Object.keys(formUpdateDiff).length > 0 ? formUpdateDiff : undefined,
            deleted: toDeleteComponents,
            layout: keepInPlaceDiff,
          },
          moduleId
        )
          .then(() => {
            get().multiplayer.broadcastUpdates({ selectedComponents: _selectedComponents }, 'components', 'delete');
            showToast();
          })
          .catch((error) => {
            toast.error('App could not be saved.');
            console.error('Error saving component changes:', error);
          });
      } else if (Object.keys(keepInPlaceDiff).length > 0) {
        // Widgets kept in place: the delete and their layouts in one request, as the batch operation sends them.
        saveComponentChanges(
          {
            create: { diff: {}, pageId: currentPageId },
            update: { diff: {} },
            delete: { diff: toDeleteComponents },
            layout: { diff: keepInPlaceDiff },
          },
          'components/batch',
          'update'
        )
          .then(() => {
            get().multiplayer.broadcastUpdates({ selectedComponents: _selectedComponents }, 'components', 'delete');
            get().multiplayer.broadcastUpdates(keepInPlaceDiff, 'components/layout', 'update');
            showToast();
          })
          .catch((error) => {
            toast.error('App could not be saved.');
            console.error('Error saving component changes:', error);
          });
      } else {
        // No Forms affected, use regular delete endpoint
        saveComponentChanges(toDeleteComponents, 'components', 'delete', moduleId)
          .then(() => {
            get().multiplayer.broadcastUpdates({ selectedComponents: _selectedComponents }, 'components', 'delete');
            showToast();
          })
          .catch((error) => {
            toast.error('App could not be saved.');
            console.error('Error saving component changes:', error);
          });
      }
    }

    componentNames.forEach((componentName) => {
      deleteComponentNameIdMapping(componentName, moduleId);
    });
  },

  pasteComponents: async (components, moduleId = 'canvas') => {
    const { addComponentToCurrentPage, saveComponentChanges, getCurrentPageId, eventsSlice } = get();
    const currentPageId = getCurrentPageId(moduleId);

    // Add the components to the current page without saving (we'll save with events in batch)
    const diff = await addComponentToCurrentPage(components, moduleId, {
      saveAfterAction: false,
      skipFormUpdate: true,
    });

    // If no components were added, return early
    if (!diff || Object.keys(diff).length === 0) {
      return false;
    }

    // Collect all events from all components for bulk creation
    const allEvents = [];
    for (const component of components) {
      const events = component.events || [];
      for (const event of events) {
        // Only add events that have required fields
        if (event?.event && event?.target && component.id != null && event?.index != null) {
          allEvents.push({
            name: event?.name,
            event: {
              ...event.event,
            },
            eventType: event.target,
            attachedTo: component.id,
            index: event.index,
          });
        }
      }
    }

    // Create components and events together in a single batch request
    const batchDiff = {
      create: {
        diff: diff,
        pageId: currentPageId,
      },
      events: allEvents,
    };

    try {
      const response = await saveComponentChanges(batchDiff, 'components/batch', 'update', moduleId);

      // Add created events to the local store
      if (response?.events && response.events.length > 0) {
        response.events.forEach((event) => {
          eventsSlice.addEvent(event, moduleId);
        });
      }

      get().multiplayer.broadcastUpdates(components, 'components', 'create');
      return true;
    } catch (error) {
      console.error('Error pasting components with events:', error);
      toast.error('Failed to paste components');
      return false;
    }
  },

  snapToGrid: (canvasWidth, x, y) => {
    const gridX = canvasWidth / 43;

    const snappedX = Math.round(x / gridX) * gridX;
    const snappedY = Math.round(y / 10) * 10;
    return [snappedX, snappedY];
  },

  setComponentLayout: (
    componentLayouts,
    newParentId,
    moduleId = 'canvas',
    { skipUndoRedo = false, updateParent = false, saveAfterAction = true, targetLayout, keepInPlace } = {}
  ) => {
    const {
      saveComponentChanges,
      withUndoRedo,
      getComponentTypeFromId,
      setResolvedComponent,
      getComponentDefinition,
      currentLayout,
      checkValueAndResolve,
      checkParentAndUpdateFormFields,
      getCurrentPageIndex,
      performBatchComponentOperations,
      updateContainerAutoHeight,
      addToDependencyGraph,
      removeNode,
    } = get();
    // Undo/redo replays a patch captured in another layout, so the caller can name the target.
    const layoutKey = targetLayout || currentLayout;
    const currentPageIndex = getCurrentPageIndex(moduleId);
    let hasParentChanged = false;
    let oldParentId;
    // Snapshot pre-mutation parents per affected component so we can revert if
    // the server's authoritative cycle guard rejects the batch.
    const oldParentByComponentId = {};

    // Reject the whole batch if any re-parent in it would form a cycle.
    // Skipping just the parent write while keeping the layout write would
    // leave widgets at coordinates measured against a parent they never
    // moved into.
    if (updateParent && newParentId) {
      const { getBaseParentId } = get();
      const pageComponents = get().modules[moduleId].pages[currentPageIndex].components;
      const cyclicId = Object.keys(componentLayouts).find((componentId) =>
        wouldCreateParentCycle(componentId, newParentId, pageComponents, getBaseParentId)
      );
      if (cyclicId) {
        const draggedName = pageComponents[cyclicId]?.component?.name || cyclicId;
        toast.error(`Cannot move "${draggedName}" here — it would create a parent-child loop.`);
        return;
      }
    }

    // Capture per-component pre-mutation parents AND layouts for the revert
    // path. The drag handler writes new coordinates (computed in the new
    // parent's coordinate system) before save fires, so a cycle reject needs
    // to restore both the parent ref AND the prior position to put the widget
    // back where it started visually.
    const oldLayoutByComponentId = {};
    if (updateParent) {
      const pageComponents = get().modules[moduleId].pages[currentPageIndex].components;
      Object.keys(componentLayouts).forEach((componentId) => {
        const comp = pageComponents[componentId];
        oldParentByComponentId[componentId] = comp?.component?.parent ?? null;
        if (comp?.layouts?.[layoutKey]) {
          oldLayoutByComponentId[componentId] = { ...comp.layouts[layoutKey] };
        }
      });
    }

    const flexChildOrderUpdates = {};

    // When updateParent is true and saveAfterAction is true, skip the save in checkParentAndUpdateFormFields
    // so we can batch the form field changes with the layout changes into a single API call
    const formFieldsDiff = updateParent
      ? checkParentAndUpdateFormFields(componentLayouts, newParentId, moduleId, { skipSave: saveAfterAction })
      : null;
    set(
      withUndoRedo((state) => {
        const page = state.modules[moduleId].pages[currentPageIndex];
        if (page) {
          // ============ Component layout update logic ============
          Object.entries(componentLayouts).forEach(([componentId, layout]) => {
            const component = page.components[componentId];
            const newParentComponentType = newParentId ? page.components[newParentId]?.component?.component : null;
            const oldParentComponentType = component?.component?.parent
              ? page.components[component.component.parent]?.component?.component
              : null;

            if (component) {
              if (newParentComponentType === 'FlexContainer' && updateParent) {
                // FlexContainer children: write only flex-specific fields, strip grid fields
                const defaultFlexLayout = createDefaultFlexChildLayout({
                  widthPx: layout.widthPx,
                  height: layout.height,
                });
                const { fillWidth, widthPx, height } = {
                  ...defaultFlexLayout,
                  ...layout,
                };
                const flexLayout = {};
                if (fillWidth !== undefined) flexLayout.fillWidth = fillWidth;
                if (widthPx !== undefined) flexLayout.widthPx = widthPx;
                if (height !== undefined) flexLayout.height = height;
                component.layouts[layoutKey] = {
                  ...component.layouts[layoutKey],
                  ...flexLayout,
                };
                // Strip absolute-grid position/width fields when moving into FlexContainer.
                delete component.layouts[layoutKey].top;
                delete component.layouts[layoutKey].left;
                delete component.layouts[layoutKey].width;
              } else if (
                oldParentComponentType === 'FlexContainer' &&
                newParentComponentType !== 'FlexContainer' &&
                updateParent
              ) {
                // Moving OUT of FlexContainer: strip flex fields, write grid fields
                const { top, left, width, height } = layout;
                component.layouts[layoutKey] = {
                  ...component.layouts[layoutKey],
                  top,
                  left,
                  width,
                  height,
                };
                delete component.layouts[layoutKey].fillWidth;
                delete component.layouts[layoutKey].widthPx;
              } else {
                component.layouts[layoutKey] = {
                  ...component.layouts[layoutKey],
                  ...layout,
                };
              }
            }
            // ============ Component layout update logic ends ===========

            // ============ Parent update logic ============
            oldParentId = component.component.parent;
            hasParentChanged = oldParentId !== newParentId;
            if (hasParentChanged && updateParent) {
              if (oldParentComponentType === 'FlexContainer' && oldParentId) {
                get().removeFlexContainerChildOrderFromDraft({
                  page,
                  parentId: oldParentId,
                  childId: componentId,
                  flexChildOrderUpdates,
                });
              }

              // Update the component's parent
              component.component.parent = newParentId;
              // Remove the component from the old parent's children list
              if (oldParentId) {
                state.containerChildrenMapping[oldParentId] = state.containerChildrenMapping[oldParentId].filter(
                  (id) => id !== componentId
                );
              } else if (state.containerChildrenMapping[moduleId].includes(componentId)) {
                state.containerChildrenMapping[moduleId] = state.containerChildrenMapping[moduleId].filter(
                  (id) => id !== componentId
                );
              }

              // Add the component to the new parent's children list
              if (newParentId) {
                if (!state.containerChildrenMapping[newParentId]) {
                  state.containerChildrenMapping[newParentId] = [];
                }
                if (!state.containerChildrenMapping[newParentId].includes(componentId)) {
                  state.containerChildrenMapping[newParentId].push(componentId);
                }
                if (newParentComponentType === 'FlexContainer') {
                  get().addFlexContainerChildOrderToDraft({
                    state,
                    page,
                    parentId: newParentId,
                    childId: componentId,
                    flexChildOrderUpdates,
                  });
                }
              } else {
                if (!state.containerChildrenMapping[moduleId].includes(componentId)) {
                  state.containerChildrenMapping[moduleId].push(componentId);
                }
              }
            }

            // ============ Parent update logic ends ============
          });

          // Every layout written here was just positioned. The server stamps its own updatedAt when it saves; until
          // then this one orders widgets saved at the same spot (dynamicHeight/solver.js compareBoxes).
          const positionedAt = new Date().toISOString();
          Object.keys(componentLayouts).forEach((componentId) => {
            const layout = page.components[componentId]?.layouts?.[layoutKey];
            if (layout) layout.updatedAt = positionedAt;
          });

          // Widgets a dynamic height drop keeps where they are drawn (dropPlan.js): only their saved top changes, in
          // this same undo step. Never re-parented: they stay in their own canvas. The whole layout is replaced, as
          // above: undo replays a layout patch as a whole layout.
          Object.entries(keepInPlace ?? {}).forEach(([componentId, top]) => {
            const component = page.components[componentId];
            const layout = component?.layouts?.[layoutKey];
            if (layout) component.layouts[layoutKey] = { ...layout, top, updatedAt: positionedAt };
          });
        }
      }, skipUndoRedo),
      false,
      'setComponentLayout'
    );

    Object.keys(componentLayouts).forEach((componentId) => {
      const newParentComponentType = getComponentTypeFromId(newParentId, moduleId);
      const oldParentComponentType = getComponentTypeFromId(oldParentId, moduleId);
      const { component } = getComponentDefinition(componentId, moduleId);

      if (
        ROW_SCOPED_WIDGET_TYPES.includes(newParentComponentType) ||
        ROW_SCOPED_WIDGET_TYPES.includes(oldParentComponentType)
      ) {
        // Add the component to the resolved store
        let resolvedComponentValues = { [componentId]: {} };

        // Update resolved values and dependency graph for each object in the component
        const objectsToUpdate = ['properties', 'general', 'generalStyles', 'others', 'styles', 'validation'];

        objectsToUpdate.forEach((paramType) => {
          if (component.definition[paramType]) {
            Object.entries(component.definition[paramType]).forEach(([property, value]) => {
              checkValueAndResolve(
                componentId,
                paramType,
                property,
                value.value,
                component,
                resolvedComponentValues,
                true,
                moduleId
              );
            });
          }
        });
        setResolvedComponent(componentId, resolvedComponentValues[componentId], moduleId);

        // // Clean up old dependency graph edges, rebuild deps, and re-resolve for the moved component
        // const rebuildComponentDeps = (cId, comp) => {
        //   // Remove all old dependency edges for this component
        //   removeNode(`components.${cId}`, moduleId);
        //   // Rebuild dependency graph and get fresh resolved values
        //   const resolvedValues = addToDependencyGraph(moduleId, cId, comp);
        //   // Set the resolved store to the flat result (replaces any stale array format)
        //   setResolvedComponent(cId, resolvedValues, moduleId);
        // };

        // rebuildComponentDeps(componentId, component);

        // // Also rebuild all descendant components so their resolved store entries
        // // and dependency graph edges match the new nesting depth
        // const allComponents = get().getCurrentPageComponents(moduleId);
        // const descendants = getAllChildComponents(allComponents, componentId);
        // descendants.forEach((child) => {
        //   const childComp = child.component;
        //   if (childComp?.definition) {
        //     rebuildComponentDeps(child.id, childComp);
        //   }
        // });

        // // After rebuilding deps, trigger the new parent ListView/Kanban's listItem/cardData
        // // dependency update so moved children get re-resolved with correct custom resolvables
        // if (newParentComponentType === 'Listview' || newParentComponentType === 'Kanban') {
        //   const customResolvableKey = newParentComponentType === 'Listview' ? 'listItem' : 'cardData';
        //   // Get the base parent ID (strip any row suffix like -0)
        //   const baseNewParentId = get().getBaseParentId(newParentId);
        //   get().updateDependencyValues(`components.${baseNewParentId}.${customResolvableKey}`, moduleId);
        // }
      }
    });

    const diff = Object.entries(componentLayouts).reduce((acc, [componentId, layout]) => {
      acc[componentId] = {
        ...(hasParentChanged && updateParent
          ? {
              component: {
                parent: newParentId,
              },
            }
          : {}),
        layouts: {
          [layoutKey]: {
            ...layout,
          },
        },
      };
      return acc;
    }, {});
    Object.entries(keepInPlace ?? {}).forEach(([componentId, top]) => {
      diff[componentId] = { layouts: { [layoutKey]: { top } } };
    });
    if (saveAfterAction) {
      // Check if we need to batch multiple operations together
      if (updateParent) {
        // Collect all component updates that need to be batched
        let updatedDiff = formFieldsDiff || {};

        Object.entries(flexChildOrderUpdates).forEach(([componentId, childOrder]) => {
          const component = getComponentDefinition(componentId, moduleId)?.component;
          if (component) {
            updatedDiff[componentId] = get().buildFlexChildOrderComponentDiff(component, childOrder);
          }
        });

        // Update container auto-height for both old and new parents
        // Get the diffs to include in the batch operation
        const newParentHeightDiff = updateContainerAutoHeight(newParentId, moduleId, {
          saveAfterAction: false,
          returnDiff: true,
        });
        const oldParentHeightDiff = updateContainerAutoHeight(oldParentId, moduleId, {
          saveAfterAction: false,
          returnDiff: true,
        });

        if (newParentHeightDiff) {
          updatedDiff = { ...updatedDiff, ...newParentHeightDiff };
        }
        if (oldParentHeightDiff) {
          updatedDiff = { ...updatedDiff, ...oldParentHeightDiff };
        }

        // Use batch operations to combine layout changes and component updates in a single API call
        // This creates only one history entry
        const revertParents = () => {
          set(
            (state) => {
              const page = state.modules[moduleId].pages[currentPageIndex];
              if (!page) return;
              Object.entries(oldParentByComponentId).forEach(([componentId, restoredParent]) => {
                const component = page.components[componentId];
                if (!component) return;
                // Restore the pre-drag layout (x/y/w/h) — without this the
                // widget stays at the new-parent coordinates but under the
                // old parent, which renders in the wrong spot.
                const restoredLayout = oldLayoutByComponentId[componentId];
                if (restoredLayout && component.layouts) {
                  component.layouts[layoutKey] = { ...restoredLayout };
                }
                const currentParent = component.component.parent;
                if (currentParent === restoredParent) return;
                component.component.parent = restoredParent;
                // Detach from current parent bucket, reattach to restored parent bucket.
                const currentBucket = currentParent || moduleId;
                if (state.containerChildrenMapping[currentBucket]) {
                  state.containerChildrenMapping[currentBucket] = state.containerChildrenMapping[currentBucket].filter(
                    (id) => id !== componentId
                  );
                }
                const restoreBucket = restoredParent || moduleId;
                if (!state.containerChildrenMapping[restoreBucket]) {
                  state.containerChildrenMapping[restoreBucket] = [];
                }
                if (!state.containerChildrenMapping[restoreBucket].includes(componentId)) {
                  state.containerChildrenMapping[restoreBucket].push(componentId);
                }
              });
            },
            false,
            { type: 'revertLayoutParentsAfterCycleReject' }
          );
        };
        performBatchComponentOperations(
          {
            updated: Object.keys(updatedDiff).length > 0 ? updatedDiff : undefined,
            layout: diff,
          },
          moduleId,
          { onCycleReject: revertParents }
        );
      } else {
        // Simple layout change (resize, move within same parent) - use the regular layout endpoint
        saveComponentChanges(diff, 'components/layout', 'update', moduleId);
        get().multiplayer.broadcastUpdates(diff, 'components/layout', 'update');
      }
    }
  },

  persistComponentDefinition: (componentId, moduleId = 'canvas') => {
    const { getCurrentPageIndex, getCurrentMode, saveComponentChanges } = get();
    const currentPageIndex = getCurrentPageIndex(moduleId);
    const currentMode = getCurrentMode(moduleId);
    const oldComponent = get().modules[moduleId].pages[currentPageIndex].components[componentId].component;
    const { events, exposedVariables, ...filteredDefinition } = oldComponent.definition || {};

    const diff = {
      [componentId]: {
        component: {
          ...oldComponent,
          definition: filteredDefinition,
        },
      },
    };

    if (currentMode !== 'view') saveComponentChanges(diff, 'components', 'update');
  },

  saveComponentPropertyChanges: (componentId, property, value, paramType, attr, moduleId = 'canvas') => {
    get().persistComponentDefinition(componentId, moduleId);

    get().multiplayer.broadcastUpdates({ componentId, property, value, paramType, attr }, 'components', 'update');
  },

  // One save and one broadcast for properties that must be applied together
  saveComponentPropertyChangesBatch: (componentId, updates, moduleId = 'canvas') => {
    if (!updates?.length) return;

    get().persistComponentDefinition(componentId, moduleId);

    get().multiplayer.broadcastUpdates({ componentId, updates }, 'components', 'update');
  },

  setComponentProperty: (
    componentId,
    property,
    value,
    paramType,
    attr = 'value',
    skipResolve = false,
    moduleId = 'canvas',
    { skipUndoRedo = false, saveAfterAction = true } = {}
  ) => {
    const {
      getCurrentPageIndex,
      saveComponentChanges,
      withUndoRedo,
      updateResolvedValues,
      generateDependencyGraphForRefs,
      removeDependency,
      getComponentDefinition,
      setValueToComponent,
      checkValueAndResolve,
      getResolvedComponent,
      setResolvedComponent,
      saveComponentPropertyChanges,
      findNearestSubcontainerAncestor,
      getCurrentMode,
      getCustomResolvables,
      setResolvedComponentByProperty,
      removePropertyNodes,
    } = get();
    const currentPageIndex = getCurrentPageIndex(moduleId);
    const componentDef = getComponentDefinition(componentId, moduleId);
    // Safety check: return early if component doesn't exist
    if (!componentDef?.component) {
      return;
    }
    const { component } = componentDef;
    // A section can be missing: pack and custom library components get definition.validation only from the server
    const oldValue = component.definition[paramType]?.[property];
    const parentId = component.parent;
    if (Array.isArray(oldValue?.value)) {
      const resolvedComponent = {
        [componentId]: deepClone(getResolvedComponent(componentId, null, moduleId) ?? {}),
      };
      const nearestListviewId = findNearestSubcontainerAncestor(parentId, moduleId);
      const index = nearestListviewId ? 0 : null;
      if (index === null) {
        resolvedComponent[componentId][paramType][property] = [];
      }
      // Entries are re-indexed on every edit, so edges for the previous indices must go before the new ones register
      removePropertyNodes(`components.${componentId}.${paramType}.${property}`, moduleId);
      const { updatedValue } = checkValueAndResolve(
        componentId,
        paramType,
        property,
        value,
        component,
        resolvedComponent,
        true,
        moduleId
      );

      if (index !== null) {
        const customResolvables = getCustomResolvables(nearestListviewId, null);
        const length = Object.keys(customResolvables).length;
        const limit = length === 0 ? 1 : length;
        for (let i = 0; i < limit; i++) {
          setResolvedComponentByProperty(
            componentId,
            paramType,
            property,
            resolvedComponent[componentId][i][paramType][property],
            i,
            moduleId
          );
        }
      } else {
        setResolvedComponent(componentId, resolvedComponent[componentId], moduleId);
        // If the value is not changed, return
        if (oldValue?.[attr] === updatedValue || oldValue === updatedValue) return;
      }

      set(
        withUndoRedo((state) => {
          const pageComponent = state.modules[moduleId].pages[currentPageIndex].components[componentId].component;
          lodashSet(pageComponent, ['definition', paramType, property, attr], updatedValue);
        }, skipUndoRedo),
        false,
        'setComponentProperty'
      );

      if (saveAfterAction) {
        saveComponentPropertyChanges(componentId, property, updatedValue, paramType, attr, moduleId);
      }
      return;
    }

    // Update the value and get new dependencies
    const { updatedValue, allRefs, unResolvedValue } =
      attr === 'value' && !skipResolve
        ? updateResolvedValues(componentId, paramType, property, value, component, null, false, moduleId)
        : { updatedValue: value, allRefs: [], unResolvedValue: value };

    // If the value is not changed, return
    if (oldValue?.[attr] === updatedValue || oldValue === updatedValue) return;

    set(
      withUndoRedo((state) => {
        const pageComponent = state.modules[moduleId].pages[currentPageIndex].components[componentId].component;
        lodashSet(pageComponent, ['definition', paramType, property, attr], updatedValue);
      }, skipUndoRedo),
      false,
      'setComponentProperty'
    );

    if (attr !== 'fxActive') {
      setValueToComponent(
        componentId,
        paramType,
        property,
        component?.parent,
        updatedValue,
        unResolvedValue,
        skipResolve,
        moduleId
      );
    }

    if (saveAfterAction) {
      saveComponentPropertyChanges(componentId, property, updatedValue, paramType, attr, moduleId);
    }

    if (attr !== 'value' || skipResolve) return;
    if (allRefs.length) {
      generateDependencyGraphForRefs(allRefs, componentId, paramType, property, unResolvedValue, true, moduleId);
    } else {
      const propertyPath = `components.${componentId}.${paramType}.${property}`;
      removeDependency(propertyPath, true, moduleId);
    }
  },

  //TO_DO : Remove this function
  setParentComponent: (
    componentId,
    newParentId,
    moduleId = 'canvas',
    { skipUndoRedo = false, saveAfterAction = true } = {}
  ) => {
    const {
      currentPageIndex,
      saveComponentChanges,
      checkValueAndResolve,
      getComponentDefinition,
      getComponentTypeFromId,
      setResolvedComponent,
      withUndoRedo,
      getBaseParentId,
    } = get();

    // Reject self-parenting or descendant-as-new-parent. Covers multiplayer
    // remote parent events and undo/redo replays that bypass the drag UX's
    // ghost guard.
    if (newParentId) {
      const pageComponents = get().modules[moduleId].pages[currentPageIndex].components;
      if (wouldCreateParentCycle(componentId, newParentId, pageComponents, getBaseParentId)) {
        const draggedName = pageComponents[componentId]?.component?.name || componentId;
        toast.error(`Cannot move "${draggedName}" here — it would create a parent-child loop.`);
        return;
      }
    }

    let oldParentId;
    set(
      withUndoRedo((state) => {
        const component = state.modules[moduleId].pages[currentPageIndex].components[componentId];
        oldParentId = component.component.parent;
        // Update the component's parent
        component.component.parent = newParentId;

        // Remove the component from the old parent's children list
        if (oldParentId) {
          state.containerChildrenMapping[oldParentId] = state.containerChildrenMapping[oldParentId].filter(
            (id) => id !== componentId
          );
        } else if (state.containerChildrenMapping[moduleId].includes(componentId)) {
          state.containerChildrenMapping[moduleId] = state.containerChildrenMapping[moduleId].filter(
            (id) => id !== componentId
          );
        }

        // Add the component to the new parent's children list
        if (newParentId) {
          if (!state.containerChildrenMapping[newParentId]) {
            state.containerChildrenMapping[newParentId] = [];
          }
          if (!state.containerChildrenMapping[newParentId].includes(componentId)) {
            state.containerChildrenMapping[newParentId].push(componentId);
          }
        } else {
          if (!state.containerChildrenMapping[moduleId].includes(componentId)) {
            state.containerChildrenMapping[moduleId].push(componentId);
          }
        }
      }, skipUndoRedo),
      false,
      { type: 'setParentComponent', payload: { componentId, newParentId } }
    );

    const newParentComponentType = getComponentTypeFromId(newParentId, moduleId);
    const oldParentComponentType = getComponentTypeFromId(oldParentId, moduleId);

    if (
      ROW_SCOPED_WIDGET_TYPES.includes(newParentComponentType) ||
      ROW_SCOPED_WIDGET_TYPES.includes(oldParentComponentType)
    ) {
      // Add the component to the resolved store
      const { component } = getComponentDefinition(componentId, moduleId);
      let resolvedComponentValues = { [componentId]: {} };

      // Update resolved values and dependency graph for each object in the component
      const objectsToUpdate = ['properties', 'general', 'generalStyles', 'others', 'styles', 'validation'];

      objectsToUpdate.forEach((paramType) => {
        if (component.definition[paramType]) {
          Object.entries(component.definition[paramType]).forEach(([property, value]) => {
            checkValueAndResolve(
              componentId,
              paramType,
              property,
              value.value,
              component,
              resolvedComponentValues,
              true,
              moduleId
            );
          });
        }
      });
      setResolvedComponent(componentId, resolvedComponentValues[componentId], moduleId);
    }

    const diff = {
      [componentId]: {
        component: {
          parent: newParentId,
        },
      },
    };

    if (saveAfterAction) {
      // If the server's authoritative cycle guard rejects this re-parent (e.g.
      // the local snapshot was stale relative to a concurrent edit), put the
      // parent back so the canvas matches what actually persisted.
      const revertParent = () => {
        set(
          (state) => {
            const component = state.modules[moduleId].pages[currentPageIndex].components[componentId];
            if (!component) return;
            component.component.parent = oldParentId ?? null;
            // Re-thread containerChildrenMapping to match the restored parent.
            if (newParentId && state.containerChildrenMapping[newParentId]) {
              state.containerChildrenMapping[newParentId] = state.containerChildrenMapping[newParentId].filter(
                (id) => id !== componentId
              );
            } else if (state.containerChildrenMapping[moduleId]) {
              state.containerChildrenMapping[moduleId] = state.containerChildrenMapping[moduleId].filter(
                (id) => id !== componentId
              );
            }
            const restoreBucket = oldParentId || moduleId;
            if (!state.containerChildrenMapping[restoreBucket]) {
              state.containerChildrenMapping[restoreBucket] = [];
            }
            if (!state.containerChildrenMapping[restoreBucket].includes(componentId)) {
              state.containerChildrenMapping[restoreBucket].push(componentId);
            }
          },
          false,
          {
            type: 'revertParentAfterCycleReject',
            payload: { componentId, oldParentId },
          }
        );
      };
      saveComponentChanges(diff, 'components', 'update', moduleId, {
        onCycleReject: revertParent,
      });
      get().multiplayer.broadcastUpdates({ componentId, newParentId }, 'components', 'parent');
    }
  },
  setSelectedComponents: (components) => {
    if (components.length === 0) {
      get().clearSelectedComponents();
      return;
    }
    set(
      (state) => {
        state.selectedComponents = components;
        state.isCanvasHeaderSelected = false;
        state.isCanvasFooterSelected = false;
        state.rightPanelSubject = { type: 'component', id: components[0] };
        if (components.length === 1) {
          if (state.isRightSidebarOpen) {
            state.activeRightSideBarTab = RIGHT_SIDE_BAR_TAB.CONFIGURATION;
          }
        }
      },
      false,
      { type: 'setSelectedComponents', payload: { components } }
    );
  },
  setSelectedComponentAsModal: (componentId, moduleId = 'canvas') => {
    if (!componentId) {
      get().clearSelectedComponents();
      return;
    }
    set(
      (state) => {
        state.selectedComponents = [componentId];
        state.isCanvasHeaderSelected = false;
        state.isCanvasFooterSelected = false;
        state.rightPanelSubject = { type: 'component', id: componentId };
        if (state.isRightSidebarOpen) {
          state.activeRightSideBarTab = RIGHT_SIDE_BAR_TAB.CONFIGURATION;
        }
      },
      false,
      { type: 'setSelectedComponentAsModal', payload: { componentId } }
    );
  },
  setFocusedParentId: (parentId) => {
    (set((state) => {
      state.focusedParentId = parentId;
    }),
      false,
      { type: 'setFocusedParentId', payload: { parentId } });
  },
  saveComponentChanges: (diff, type, operation, moduleId = 'canvas', { onCycleReject } = {}) => {
    const { getAppId, currentVersionId, getCurrentPageId, trackAppSave } = get();
    const appId = getAppId(moduleId);
    const currentPageId = getCurrentPageId(moduleId);

    return new Promise((resolve) => {
      trackAppSave(
        () =>
          appVersionService.autoSaveApp(
            appId,
            currentVersionId,
            diff,
            type,
            currentPageId,
            operation,
            false, // isUserSwitchedVersion
            false // isComponentCutProcess
          ),
        moduleId
      )
        .then((response) => {
          resolve(response);
        })
        .catch((error) => {
          // handle-response.js rejects with { error: <message string>, data: <full body>, statusCode }.
          // The structured fields (code, componentId) live on `error.data`, not on the message string.
          const errorBody = error?.data || error?.response?.data || error;
          const errorMsg = errorBody?.message || error?.error;
          const isCycleReject =
            errorBody?.code === 'PARENT_CYCLE_DETECTED' ||
            (typeof errorMsg === 'string' && errorMsg.includes('parent-child loop'));
          if (isCycleReject) {
            // Caller-supplied revert restores pre-mutation parent refs locally
            // so the canvas matches the authoritative server state.
            if (typeof onCycleReject === 'function') {
              try {
                onCycleReject();
              } catch (revertErr) {
                console.error('Error reverting after parent-cycle reject:', revertErr);
              }
            }
            toast.error(errorMsg || 'Move rejected: would create a parent-child loop.');
          } else {
            toast.error('App could not be saved.');
          }
          console.error('Error saving component changes:', error);
          resolve(null);
        });
    });
  },

  turnOffAutoComputeLayout: async (moduleId = 'canvas') => {
    const { appStore, getCurrentPageId, currentVersionId } = get();
    const app = appStore.modules[moduleId].app;
    const currentPageId = getCurrentPageId(moduleId);
    set(
      (state) => {
        const currentPageIndex = state.modules[moduleId].pages.findIndex((page) => page.id === currentPageId);
        state.modules[moduleId].pages[currentPageIndex].autoComputeLayout = false;
      },
      false,
      'turnOffAutoComputeLayout'
    );

    await savePageChanges(
      app.appId,
      currentVersionId,
      currentPageId,
      {
        autoComputeLayout: false,
      },
      'update',
      'pages',
      get().trackAppSave
    );
  },
  turnOnAutoComputeLayout: async (moduleId = 'canvas') => {
    const { appStore, getCurrentPageId, currentVersionId, getCurrentPageComponents, withUndoRedo, setComponentLayout } =
      get();
    const app = appStore.modules[moduleId].app;
    const currentPageId = getCurrentPageId(moduleId);
    const updatedBoxes = computeAutoMobileLayout(getCurrentPageComponents(moduleId));

    // One producer, so immer's inverse patches carry the pre-stack layouts and one undo restores both.
    set(
      withUndoRedo((state) => {
        const currentPageIndex = state.modules[moduleId].pages.findIndex((page) => page.id === currentPageId);
        state.modules[moduleId].pages[currentPageIndex].autoComputeLayout = true;
        Object.entries(updatedBoxes).forEach(([id, box]) => {
          const component = state.modules[moduleId].pages[currentPageIndex].components[id];
          if (component?.layouts?.mobile) {
            component.layouts.mobile = { ...component.layouts.mobile, ...box };
          }
        });
      }),
      false,
      'turnOnAutoComputeLayout'
    );
    await savePageChanges(
      app.appId,
      currentVersionId,
      currentPageId,
      {
        autoComputeLayout: true,
      },
      'update',
      'pages',
      get().trackAppSave
    );
    setComponentLayout(updatedBoxes, undefined, moduleId, {
      skipUndoRedo: true,
    });
  },
  setAutoComputeLayout: async (value, moduleId = 'canvas') => {
    const { appStore, getCurrentPageId, currentVersionId, getShouldFreeze } = get();
    // The undo hotkey only checks isEditorReadOnly, which is narrower than the freeze check.
    if (getShouldFreeze()) return;
    const app = appStore.modules[moduleId].app;
    const currentPageId = getCurrentPageId(moduleId);
    set(
      (state) => {
        const currentPageIndex = state.modules[moduleId].pages.findIndex((page) => page.id === currentPageId);
        state.modules[moduleId].pages[currentPageIndex].autoComputeLayout = value;
      },
      false,
      'setAutoComputeLayout'
    );
    await savePageChanges(
      app.appId,
      currentVersionId,
      currentPageId,
      {
        autoComputeLayout: value,
      },
      'update',
      'pages',
      get().trackAppSave
    );
  },
  setWidgetDeleteConfirmation: (value, second = null) => {
    if (value) {
      const components = get().getCurrentPageComponents?.() ?? {};
      const requested = Array.isArray(second) ? second : (get().selectedComponents ?? []);
      const allowed = withoutCodePageRoots(requested, components);
      if (requested.length && !allowed.length) return;
      if (Array.isArray(second)) second = allowed;
    }
    set((state) => {
      state.showWidgetDeleteConfirmation = value;
      if (!value) {
        state.widgetDeleteConfirmationTargets = null;
        return;
      }
      // Canvas/hotkey/inspector pass a boolean isModuleEditor. The component tree
      // passes an explicit id list so it can delete without stealing canvas selection.
      if (Array.isArray(second)) {
        state.widgetDeleteConfirmationTargets = second;
      } else {
        state.deleteTargetIsModuleEditor = Boolean(second);
        state.widgetDeleteConfirmationTargets = null;
      }
    });
  },

  getCurrentPageId: (moduleId = 'canvas') => get().modules[moduleId].currentPageId,
  getCurrentPageIndex: (moduleId = 'canvas') => get().modules[moduleId].currentPageIndex,

  getComponentsFromAllPages: (moduleId = 'canvas') => {
    const { modules } = get();
    return Object.fromEntries(
      modules[moduleId].pages.flatMap((page) =>
        Object.entries(page.components).map(([id, { component }]) => [id, component.name])
      )
    );
  },

  getCurrentPageComponents: (moduleId = 'canvas') => {
    const { modules, getCurrentPageId } = get();
    const currentPageId = getCurrentPageId(moduleId);
    const currentPageIndex = modules[moduleId].pages.findIndex((page) => page.id === currentPageId);
    return modules[moduleId].pages[currentPageIndex]?.components || [];
  },

  getCurrentPageComponentIds: (moduleId = 'canvas') => {
    const { pages, getCurrentPageId, modules } = get();
    const currentPageId = getCurrentPageId(moduleId);
    const currentPageIndex = modules[moduleId].pages.findIndex((page) => page.id === currentPageId);
    return Object.keys(pages[currentPageIndex]?.components || {});
  },

  getCurrentPage: (moduleId = 'canvas') => {
    const { modules, getCurrentPageId } = get();
    const currentPageId = getCurrentPageId(moduleId);
    const currentPage = modules[moduleId].pages.find((page) => page.id === currentPageId);
    return currentPage;
  },

  // Get the component definition from the component id
  getComponentDefinition: (componentId, moduleId = 'canvas') => {
    const currentPage = get().modules[moduleId].pages.find((page) => page.id === get().getCurrentPageId(moduleId));
    // if (componentId === 'd78554b8-2af0-4add-9d7d-0032bb4c90ce')
    // console.trace('here--- getComponentDefinition--- ', componentId, moduleId, currentPage?.components[componentId]);
    return currentPage?.components[componentId];
  },

  getComponentIdFromName: (componentName, moduleId = 'canvas') => {
    const { modules } = get();
    return modules?.[moduleId]?.componentNameIdMapping?.[componentName];
  },
  // Get the component name from the component id
  getComponentNameFromId: (componentId, moduleId = 'canvas') => {
    const { modules, getCurrentPageIndex } = get();
    const currentPageIndex = getCurrentPageIndex(moduleId);
    return modules[moduleId].pages[currentPageIndex]?.components[componentId]?.component.name;
  },
  getComponentTypeFromId: (componentId, moduleId = 'canvas') => {
    const { modules, getCurrentPageIndex } = get();
    const currentPageIndex = getCurrentPageIndex(moduleId);
    return modules[moduleId].pages[currentPageIndex]?.components[componentId]?.component.component;
  },
  getComponentNameIdMapping: (moduleId = 'canvas') => {
    const { modules } = get();
    return modules[moduleId].componentNameIdMapping;
  },
  getComponentIdNameMapping: (moduleId = 'canvas') => {
    const { getComponentNameIdMapping } = get();
    return Object.fromEntries(Object.entries(getComponentNameIdMapping(moduleId)).map(([name, id]) => [id, name]));
  },
  getSelectedComponentsDefinition: (moduleId = 'canvas') => {
    const { selectedComponents, getCurrentPageComponents } = get();
    const allComponents = getCurrentPageComponents(moduleId);
    const _selected = [];
    for (let componentId of selectedComponents) {
      const component = {
        component: allComponents?.[componentId]?.component,
        layouts: allComponents?.[componentId]?.layouts,
        parent: allComponents?.[componentId]?.component?.parent,
        id: componentId,
      };
      _selected.push(component);
    }
    return _selected;
  },
  getSelectedComponents: () => {
    return get().selectedComponents;
  },
  getQueryNameIdMapping: (moduleId = 'canvas') => {
    const { modules } = get();
    return modules[moduleId].queryNameIdMapping;
  },
  getQueryIdNameMapping: (moduleId = 'canvas') => {
    const { modules } = get();
    return modules[moduleId].queryIdNameMapping;
  },
  getQueryIdFromName: (queryName, moduleId = 'canvas') => {
    const { modules } = get();
    return modules[moduleId].queryNameIdMapping[queryName];
  },
  getContainerChildrenMapping: (id) => {
    const { containerChildrenMapping } = get();
    return containerChildrenMapping[id] || [];
  },
  getChildComponents: (parentId, moduleId = 'canvas') => {
    const { getCurrentPageComponents } = get();
    const allComponents = getCurrentPageComponents(moduleId);
    const childComponents = Object.entries(allComponents)
      .filter(([_, component]) => component.component.parent === parentId)
      .reduce((acc, [id, component]) => {
        acc[id] = { component };
        return acc;
      }, {});
    return childComponents;
  },
  applyDependencyUpdate: (
    dependency,
    path,
    moduleId = 'canvas',
    parentIndices = [],
    preloadedExposedValues,
    batchedStateMutations = null
  ) => {
    const {
      getAllExposedValues,
      getNodeData,
      getEntityResolvedValueLength,
      updateChildComponentResolvedValues,
      getComponentTypeFromId,
    } = get();
    const applyOrQueueMutation = (mutator) => {
      if (Array.isArray(batchedStateMutations)) {
        batchedStateMutations.push(mutator);
        return;
      }

      set(
        (state) => {
          mutator(state);
        },
        false,
        'updateDependencyValues'
      );
    };

    // Declared variable sentinel - recompute the variable's value from its definition
    if (dependency.endsWith(VARIABLE_DEFINITION_NODE_SUFFIX)) {
      const nodeData = getNodeData(dependency, moduleId);
      if (nodeData?.scope && nodeData?.name) get().recomputeVariableDefinition(nodeData.scope, nodeData.name, moduleId);
      return;
    }

    // Handle query options sentinel - trigger re-run instead of resolution
    if (dependency.endsWith('.__options__')) {
      const nodeData = getNodeData(dependency, moduleId);
      if (nodeData?.queryId) {
        const query = get().dataQuery?.queries?.modules?.[moduleId]?.find((q) => q.id === nodeData.queryId);
        if (query?.options?.runOnDependencyChange) {
          // Use live name from store (queryIdNameMapping is updated on rename)
          const queryName = get().modules[moduleId]?.queryIdNameMapping?.[nodeData.queryId] || query.name;
          scheduleQueryRerun(nodeData.queryId, queryName, query.kind, moduleId, get);
        }
      }
      return;
    }

    const itemsLength = getEntityResolvedValueLength(dependency, moduleId, parentIndices);
    // If the component is depend on listView/Kanban then update all child components (0 to listItem length) with new value
    if (itemsLength) {
      updateChildComponentResolvedValues(dependency, path, itemsLength, moduleId, parentIndices);
      return;
    }

    const [entityType, entityId, type, ...keys] = dependency.split('.');
    const key = keys.join('.');
    const unResolvedValue = getNodeData(dependency, moduleId);
    const exposedValues = preloadedExposedValues || getAllExposedValues(moduleId);
    const resolvedValue = resolveDynamicValues(unResolvedValue, exposedValues, {}, false, []);

    if (type === undefined) {
      applyOrQueueMutation((state) => {
        // This will set the value for fx on canvas backgroundColor & page settings
        state.resolvedStore.modules[moduleId][entityType][entityId] = resolvedValue;
      });
      return;
    }

    const shouldValidate = entityType === 'components' && entityId;
    const validatedValue = shouldValidate
      ? get().debugger.validateProperty(entityId, type, key, resolvedValue, moduleId)
      : resolvedValue;

    // logic to handle the key like options[0].visible. It will resolve the visible directly and update the resolved store
    if (hasArrayNotation(key)) {
      const keys = parsePropertyPath(key);
      if (isKeyValuePairFieldCustomRule(getComponentTypeFromId(entityId, moduleId), key)) return;
      // Triggering a re-render of the table component if any of the dependent component is updated
      // This is done to calculate the callValues in the table component
      // Need to find a better way to handle this
      if (getComponentTypeFromId(entityId, moduleId) === 'Table') {
        applyOrQueueMutation((state) => {
          let entity = state.resolvedStore.modules[moduleId][entityType][entityId];
          if (!entity) return;
          if (Array.isArray(entity)) {
            // Deep copies of the default throughout: a shallow { ...DEFAULT } shared its nested objects, which the store
            // freezes, so a later write into a Kanban or List view card's component threw and crashed the board.
            entity = entity[0] || deepClone(DEFAULT_COMPONENT_STRUCTURE);
            state.resolvedStore.modules[moduleId][entityType][entityId] = entity;
          }
          const currentShouldRender = entity?.properties?.shouldRender ?? 0;
          lodashSet(entity, ['properties', 'shouldRender'], currentShouldRender + 1);
        });
      } else {
        applyOrQueueMutation((state) => {
          let entity = state.resolvedStore.modules[moduleId][entityType][entityId];
          if (!entity) return;
          if (Array.isArray(entity)) {
            entity = entity[0] || deepClone(DEFAULT_COMPONENT_STRUCTURE);
            state.resolvedStore.modules[moduleId][entityType][entityId] = entity;
          }
          lodashSet(
            entity,
            [type, ...keys],
            getComponentTypeFromId(entityId, moduleId) === 'Table' ? unResolvedValue + ' ' : validatedValue
          );
        });
      }
    } else {
      applyOrQueueMutation((state) => {
        let entity = state.resolvedStore.modules[moduleId][entityType][entityId];
        // Guard: stale dependency-graph entry referencing a component that no longer
        // exists in the current resolvedStore (e.g. right after a version/env switch,
        // before the graph is rebuilt) — nothing to update.
        if (!entity) return;
        if (Array.isArray(entity)) {
          entity = entity[0] || deepClone(DEFAULT_COMPONENT_STRUCTURE);
          state.resolvedStore.modules[moduleId][entityType][entityId] = entity;
        }
        if (!entity[type]) {
          entity[type] = {};
        }
        entity[type][key] = validatedValue;
      });
    }
  },

  updateDependencyValuesBatch: (paths = [], moduleId = 'canvas', parentIndices = []) => {
    const { getDependencies, applyDependencyUpdate, getAllExposedValues } = get();
    const uniqueDependencies = new Map();
    const exposedValues = getAllExposedValues(moduleId);
    const batchedStateMutations = [];

    paths.forEach((path) => {
      const dependencies = getDependencies(path, moduleId);
      if (!dependencies?.length) return;

      dependencies.forEach((dependency) => {
        if (!uniqueDependencies.has(dependency)) {
          uniqueDependencies.set(dependency, path);
        }
      });
    });

    uniqueDependencies.forEach((sourcePath, dependency) => {
      applyDependencyUpdate(dependency, sourcePath, moduleId, parentIndices, exposedValues, batchedStateMutations);
    });

    if (batchedStateMutations.length > 0) {
      set(
        (state) => {
          batchedStateMutations.forEach((mutator) => mutator(state));
        },
        false,
        'updateDependencyValuesBatch'
      );
    }
  },

  // `excludeComponentIds` skips dependents owned by those components, eg. a component being deleted whose own
  // property reads its own exposed value (ProgressBar label). It is already gone, so re-resolving it would throw.
  updateDependencyValues: (path, moduleId = 'canvas', parentIndices = [], excludeComponentIds = []) => {
    const { getDependencies, applyDependencyUpdate } = get();
    const dependencies = getDependencies(path, moduleId);
    if (!dependencies?.length) return;

    dependencies.forEach((dependency) => {
      if (excludeComponentIds.includes(dependency.split('.')[1])) return;
      applyDependencyUpdate(dependency, path, moduleId, parentIndices);
    });
  },
  computePageSettings: (currentPageSettings) => {
    try {
      const pageSettingMeta = cloneDeep(pageConfig);
      const mergedSettings = merge({}, pageSettingMeta.definition, currentPageSettings);
      return {
        ...pageConfig,
        definition: {
          ...mergedSettings,
        },
      };
    } catch (error) {
      console.log(error);
      return Promise.reject(error);
    }
  },

  getParentIdFromDependency: (dependency, moduleId = 'canvas') => {
    const { getComponentDefinition } = get();
    const componentId = dependency.split('.')[1];
    const component = getComponentDefinition(componentId, moduleId);
    return component?.component?.parent;
  },

  updateChildComponentResolvedValues: (dependency, path, length, moduleId = 'canvas', parentIndices = []) => {
    const {
      getCustomResolvables,
      getNodeData,
      getParentIdFromDependency,
      findNearestSubcontainerAncestor,
      updateRowScope,
    } = get();
    const [entityType, entityId, type, ...keys] = dependency.split('.');
    // Array properties (eg. menuItems[0].label) carry dots after the index, so the tail must be
    // rejoined and written through its parsed path. Writing it as a flat key would store
    // properties['menuItems[0].label'] and leave the actual array entry stale forever.
    const key = keys.join('.');
    const propertyPath = hasArrayNotation(key) ? parsePropertyPath(key) : null;
    const parentId = getParentIdFromDependency(dependency, moduleId);
    // Walk up to find the nearest ListView ancestor for customResolvables lookup
    const nearestListviewId = parentId ? findNearestSubcontainerAncestor(parentId, moduleId) : null;
    const resolvableParentId = nearestListviewId || parentId;
    const unResolvedValue = getNodeData(dependency, moduleId);
    const shouldValidate = entityType === 'components' && entityId;

    // Collect all resolved values first, then apply in a single batched store update.
    //
    // Row-scoped resolution: when a dependency like components.checkbox-uuid.value fires,
    // we re-resolve the dependent expression for ALL rows. For each row, updateRowScope
    // swaps the overlay's descendant entries to that row's values, so the resolver sees
    // components['checkbox-uuid'] as a plain object (row-specific) instead of the full array.
    //
    // Note: currently re-resolves all rows even if only one row changed. The store update
    // below is batched, and React skips re-renders for rows where the resolved value didn't
    // change, so the DOM cost is minimal.
    const { scopeCtx, scopedState } = buildRowScopedState({
      get,
      listviewId: resolvableParentId,
      moduleId,
    });

    // For lazy parents (eg. Table expandable rows),
    // only resolve required rows instead of all 0..length-1.
    // This is a no-op for ListView/Kanban.
    // Index 0 is always included: it is the template a row falls back to until it is expanded and
    // resolved, so a stale index 0 would make a row expanded after this update show an old value.
    const { isLazyResolvableParent, getLazyRowIndices } = get();
    const isLazy = isLazyResolvableParent(resolvableParentId, moduleId);
    const indicesToResolve = isLazy
      ? getLazyRowIndices(resolvableParentId, moduleId, true)
      : Array.from({ length }, (_, i) => i);
    if (indicesToResolve.length === 0) return;

    const updates = [];
    for (const i of indicesToResolve) {
      const rowCustomResolvables = getCustomResolvables(resolvableParentId, i, moduleId, parentIndices);
      if (scopeCtx) updateRowScope(scopeCtx, i);
      const resolvedValue = resolveDynamicValues(unResolvedValue, scopedState, rowCustomResolvables, false, []);
      const validatedValue = shouldValidate
        ? get().debugger.validateProperty(entityId, type, key, resolvedValue, moduleId)
        : resolvedValue;

      updates.push({ index: i, value: validatedValue });
    }

    // Writes one row's resolved value, honouring array notation in the property path.
    const writeResolvedValue = (rowEntry, value) => {
      if (!rowEntry[type]) rowEntry[type] = {};
      if (propertyPath) lodashSet(rowEntry, [type, ...propertyPath], value);
      else rowEntry[type][key] = value;
    };

    // Builds a missing row entry from the template row. For array properties the branch of the
    // template being written into is cloned, otherwise every row would share one array instance.
    const createRowEntry = (template) => {
      const typeValues = { ...(template?.[type] || {}) };
      if (propertyPath) {
        typeValues[propertyPath[0]] = cloneDeep(typeValues[propertyPath[0]]);
      }
      // A fresh copy of the default, never the shared object: its nested objects would be frozen by the store on the
      // first write and every later write into them would throw ("Cannot assign to read only property").
      return { ...(template || deepClone(DEFAULT_COMPONENT_STRUCTURE)), [type]: typeValues };
    };

    // Single batched update instead of N individual set() calls
    set(
      (state) => {
        // Lazy parents skip updateChildComponentsLength, so a descendant may still hold its
        // pre-row plain object — seed it as the row 0 template before writing row entries.
        if (!Array.isArray(state.resolvedStore.modules[moduleId][entityType][entityId])) {
          const existing = state.resolvedStore.modules[moduleId][entityType][entityId];
          state.resolvedStore.modules[moduleId][entityType][entityId] = [
            existing || deepClone(DEFAULT_COMPONENT_STRUCTURE),
          ];
        }
        const entityStore = state.resolvedStore.modules[moduleId][entityType][entityId];
        if (parentIndices.length === 0) {
          updates.forEach(({ index, value }) => {
            // Guard: if entityStore[index] is a stale nested array, unwrap to first element
            if (entityStore[index] && Array.isArray(entityStore[index])) {
              entityStore[index] = entityStore[index][0] || deepClone(DEFAULT_COMPONENT_STRUCTURE);
            }
            // Also guard entityStore[0] used as template
            const template = Array.isArray(entityStore[0]) ? entityStore[0][0] : entityStore[0];
            if (!entityStore[index]) {
              entityStore[index] = createRowEntry(template);
            }
            writeResolvedValue(entityStore[index], value);
          });
        } else {
          // Navigate to the correct nested level using parentIndices
          updates.forEach(({ index, value }) => {
            const indices = [...parentIndices, index];
            // Ensure root is an array
            if (!Array.isArray(state.resolvedStore.modules[moduleId][entityType][entityId])) {
              state.resolvedStore.modules[moduleId][entityType][entityId] = [];
            }
            let current = state.resolvedStore.modules[moduleId][entityType][entityId];
            for (let j = 0; j < indices.length - 1; j++) {
              if (!current[indices[j]]) {
                current[indices[j]] = [];
              } else if (!Array.isArray(current[indices[j]])) {
                // Transition flat→nested: wrap existing resolved component in array
                current[indices[j]] = [current[indices[j]]];
              }
              current = current[indices[j]];
            }
            const lastIdx = indices[indices.length - 1];
            // Guard: if current[lastIdx] is a stale nested array, unwrap to first element
            if (current[lastIdx] && Array.isArray(current[lastIdx])) {
              current[lastIdx] = current[lastIdx][0] || deepClone(DEFAULT_COMPONENT_STRUCTURE);
            }
            if (!current[lastIdx]) {
              // Also guard source (current[0]) if it's an array
              let source = current[0];
              if (source && Array.isArray(source)) {
                source = source[0];
              }
              current[lastIdx] = createRowEntry(source);
            }
            writeResolvedValue(current[lastIdx], value);
          });
        }
      },
      false,
      'batchUpdateChildComponents'
    );
  },

  getParentComponentType: (parentId, moduleId) => {
    if (!parentId) return null;
    const { modules, getCurrentPageIndex, getBaseParentId } = get();
    const currentPageIndex = getCurrentPageIndex(moduleId);
    // Remove the tab id or any other details from the parent id (ie, -modal, -calendar, -0 from parentId)
    const parentUUID = getBaseParentId(parentId);
    const component = modules[moduleId].pages[currentPageIndex].components[parentUUID];
    if (!component) return null;

    return component.component.component;
  },

  // Return the length of the resolved value of the component.
  // For components inside a ListView, the authoritative row count comes from
  // the nearest ListView ancestor's customResolvables — not from the component's
  // own resolved array, which may still be undersized on refresh (grandchildren
  // are initialised at index 0 only during initDependencyGraph because the
  // ListView data isn't available yet at that point).
  getEntityResolvedValueLength: (dependency, moduleId = 'canvas', parentIndices = []) => {
    const { resolvedStore, getParentIdFromDependency, findNearestSubcontainerAncestor, getCustomResolvables } = get();
    const [entityType, entityId, type, key] = dependency.split('.');
    let data = resolvedStore.modules[moduleId]?.[entityType]?.[entityId];
    if (typeof data === 'string') return undefined;
    // Navigate to nested level if parentIndices are provided
    for (let i = 0; i < parentIndices.length; i++) {
      if (!Array.isArray(data)) return undefined; // Not yet nested, treat as flat
      data = data?.[parentIndices[i]];
      if (!data) return undefined;
    }

    // If the component is inside a ListView, use the ListView's data length
    // so that all rows are resolved even if this component's array hasn't
    // been fully sized yet (e.g. grandchildren on page refresh).
    if (Array.isArray(data)) {
      const parentId = getParentIdFromDependency(dependency, moduleId);
      const nearestListviewId = parentId ? findNearestSubcontainerAncestor(parentId, moduleId) : null;
      if (nearestListviewId) {
        const customResolvables = getCustomResolvables(nearestListviewId, null, moduleId, parentIndices);
        const lvLength = Array.isArray(customResolvables) ? customResolvables.length : 0;
        if (lvLength > 0) return lvLength;
      }
    }

    return data?.length;
  },

  // Returns dependency references for the listItem custom resolvable keyword.
  // Called during dependency graph construction to register what store paths an expression depends on.
  //
  // Note: this function previously also handled the `siblings` keyword, which required mapping
  // siblings.componentName.property → components.<uuid>.property. That handling was removed
  // because sibling references now use the standard {{components.componentName.value}} syntax.
  // The AST already converts component names to UUIDs (components.radiobutton1 → components['uuid']),
  // so these references are registered as normal component dependencies automatically — no special
  // handling needed here. Row-scoping is handled transparently at resolution time via
  // prepareRowScope/updateRowScope.
  getCustomResolvableReference: (value, parentId, moduleId) => {
    const { findNearestSubcontainerAncestor } = get();
    const nearestAncestorId = findNearestSubcontainerAncestor(parentId, moduleId);
    if (!nearestAncestorId) return [];

    const refs = [];

    // listItem — coarse dependency on the ListView.
    // listItem changes atomically (the entire data array is replaced at once via updateCustomResolvables),
    // so property-level tracking (e.g., tracking listItem.name vs listItem.price separately) wouldn't help —
    // all properties change in the same event. One coarse trigger is correct and sufficient.
    if ((value.includes('listItem') && checkSubstringRegex(value, 'listItem')) || value === '{{listItem}}') {
      refs.push({
        entityType: 'components',
        entityNameOrId: nearestAncestorId,
        entityKey: 'listItem',
      });
    }

    // cardData — coarse dependency on the Kanban (same pattern as listItem above).
    if ((value.includes('cardData') && checkSubstringRegex(value, 'cardData')) || value === '{{cardData}}') {
      refs.push({
        entityType: 'components',
        entityNameOrId: nearestAncestorId,
        entityKey: 'cardData',
      });
    }

    // rowData — coarse dependency on the Table (same pattern as listItem above).
    if ((value.includes('rowData') && checkSubstringRegex(value, 'rowData')) || value === '{{rowData}}') {
      refs.push({
        entityType: 'components',
        entityNameOrId: nearestAncestorId,
        entityKey: 'rowData',
      });
    }

    return refs;
  },

  // Walk up from startParentId through component.parent links to find the nearest row-scoped ancestor whose widget type is included in ROW_SCOPED_WIDGET_TYPES.
  // Returns the base UUID of that ancestor, or null if none found.
  findNearestSubcontainerAncestor: (startParentId, moduleId) => {
    const { getBaseParentId, getComponentDefinition } = get();
    const visited = new Set();
    let currentId = startParentId;
    while (currentId) {
      const baseId = getBaseParentId(currentId) || currentId;
      if (visited.has(baseId)) return null;
      visited.add(baseId);
      const def = getComponentDefinition(baseId, moduleId);
      if (!def) return null;
      if (isRowScopedParent(def.component?.component, currentId, baseId)) return baseId;
      currentId = def.component?.parent;
    }
    return null;
  },

  replaceIdsWithName: (input, moduleId = 'canvas') => {
    const { getComponentsFromAllPages, getQueryIdNameMapping } = get();
    return replaceIdsWithNameUsing(input, {
      components: getComponentsFromAllPages(moduleId), // Getting components from all pages to avoid showing IDs on queries when the component is not on the current page
      queries: getQueryIdNameMapping(moduleId),
    });
  },
  calculateMoveableBoxHeightWithId: (
    componentId,
    currentLayout,
    stylesDefinition,
    moduleId = 'canvas',
    resolvedStyleAlignment,
    resolvedStyleLegacyInputSize,
    resolvedPropertyLabel
  ) => {
    const componentDefinition = get().getComponentDefinition(componentId, moduleId);
    const layoutData = componentDefinition?.layouts?.[currentLayout];
    const componentType = componentDefinition?.component?.component;
    const label = componentDefinition?.component?.definition?.properties?.label;
    const getAllExposedValues = get().getAllExposedValues;
    // Early return for non input components
    if (!INPUT_COMPONENTS_FOR_FORM_SET.has(componentType)) {
      return layoutData?.height;
    }
    const { alignment = { value: null }, auto = { value: null } } = stylesDefinition ?? {};
    const width = stylesDefinition?.width ?? stylesDefinition?.labelWidth ?? { value: null };
    const resolvedLabelLength = resolveInputCanvasLabelLength(label?.value, (value) =>
      resolvedPropertyLabel !== undefined
        ? resolvedPropertyLabel
        : resolveDynamicValues(value + '', getAllExposedValues(moduleId))
    );
    const resolvedWidth = resolveDynamicValues(width?.value + '', getAllExposedValues(moduleId)) ?? 0;
    const resolvedAuto = resolveDynamicValues(auto?.value + '', getAllExposedValues(moduleId)) ?? false;
    const labelType = componentDefinition?.component?.definition?.properties?.labelType;
    const resolvedLabelType = labelType
      ? (resolveDynamicValues(labelType.value + '', getAllExposedValues(moduleId)) ?? 'auto')
      : undefined;
    const legacyInputSizeProperty = componentDefinition?.component?.definition?.properties?.legacyInputSize;
    const resolvedLegacyInputSize =
      resolvedStyleLegacyInputSize ??
      (legacyInputSizeProperty
        ? (resolveDynamicValues(legacyInputSizeProperty.value + '', getAllExposedValues(moduleId)) ?? false)
        : false);

    const { alignment: resolvedAlignment, isDynamicAlignment } = resolveInputCanvasAlignment({
      alignment: alignment.value,
      hasLegacyInputSizeProperty: Boolean(legacyInputSizeProperty),
      legacyInputSize: resolvedLegacyInputSize,
      resolveValue: (value) => resolvedStyleAlignment ?? get().getResolvedValue(value, {}, moduleId),
    });

    return calculateInputCanvasHeight({
      height: layoutData?.height,
      alignment: alignment.value && resolvedAlignment,
      labelLength: resolvedLabelLength,
      width: resolvedWidth,
      auto: resolvedAuto,
      labelType: resolvedLabelType,
      legacyInputSize: resolvedLegacyInputSize,
      isDynamicAlignment,
    });
  },
  getIsAutoMobileLayout: (moduleId = 'canvas') => {
    const { getCurrentPage } = get();
    const currentPage = getCurrentPage(moduleId);
    return currentPage?.autoComputeLayout;
  },
  setModalOpenOnCanvas: (modalId, isOpen) => {
    const { modalsOpenOnCanvas } = get();
    let newModalOpenOnCanvas = [];

    if (isOpen) {
      newModalOpenOnCanvas = [...modalsOpenOnCanvas, modalId];
    } else {
      newModalOpenOnCanvas = modalsOpenOnCanvas.filter((id) => id !== modalId);
    }
    set((state) => {
      state.modalsOpenOnCanvas = newModalOpenOnCanvas;
    });
  },
  checkIfComponentIsModule: (componentId, moduleId = 'canvas') =>
    get().getComponentDefinition(componentId, moduleId)?.component?.component === 'ModuleViewer',
  updateContainerAutoHeight: (
    componentId,
    moduleId = 'canvas',
    { saveAfterAction = true, returnDiff = false } = {}
  ) => {
    if (
      !componentId ||
      componentId === 'canvas' ||
      componentId.includes('-header') ||
      componentId.includes('-footer')
    ) {
      return returnDiff ? null : undefined;
    }
    const { currentLayout, getCurrentPageComponents, setComponentProperty, getCurrentPageIndex } = get();
    const allComponents = getCurrentPageComponents();

    const childComponents = getAllChildComponents(allComponents, componentId);
    const maxHeight = Object.values(childComponents).reduce((max, component) => {
      // Added this logic to handle the top alignment for the component
      const top = component?.component?.definition?.styles?.alignment?.value === 'top' ? 20 : 0;
      const layout = component?.layouts?.[currentLayout];
      if (!layout) {
        return max;
      }
      const sum = layout.top + layout.height + top;
      return Math.max(max, sum);
    }, 0);

    const componentDef = getCurrentPageComponents(moduleId)[componentId];
    // If the component doesn't exist, return early (can happen during cross-container moves)
    if (!componentDef?.component) {
      return returnDiff ? null : undefined;
    }
    const currentCanvasHeight = componentDef?.component?.definition?.properties?.canvasHeight?.value;
    if (currentCanvasHeight === maxHeight) {
      return returnDiff ? null : undefined;
    }

    setComponentProperty(componentId, `canvasHeight`, maxHeight, 'properties', 'value', false, moduleId, {
      saveAfterAction,
    });

    // Return the diff if requested (for batching with other operations)
    if (returnDiff) {
      const currentPageIndex = getCurrentPageIndex(moduleId);
      const component = get().modules[moduleId].pages[currentPageIndex].components[componentId]?.component;
      if (component) {
        const { events, exposedVariables, ...filteredDefinition } = component.definition || {};
        return {
          [componentId]: {
            component: {
              ...component,
              definition: filteredDefinition,
            },
          },
        };
      }
    }
  },

  /**
   * Generates a unique component name from the base name by appending a number if necessary.
   * @param {string} baseName - The base name for the component
   * @returns {string} Unique component name
   */
  generateUniqueComponentNameFromBaseName: (baseName, moduleId = 'canvas') => {
    const { getComponentNameIdMapping } = get();
    const componentNameIdMapping = getComponentNameIdMapping(moduleId);

    let uniqueName = baseName;
    let counter = 1;

    while (Object.keys(componentNameIdMapping).includes(uniqueName)) {
      uniqueName = `${baseName}${counter}`;
      counter++;
    }

    return uniqueName;
  },
  buildComponentDefinition: (componentDefinitions, moduleId = 'canvas') => {
    const { getCurrentPageComponents } = get();
    return componentDefinitions.reduce((acc, componentDefinition) => {
      const currentComponents = {
        ...getCurrentPageComponents(moduleId),
        ...Object.fromEntries(acc.map((component) => [component.id, component])),
      };

      // When component is dropped on canvas for the first time
      // In default component definition, .name holds the correct computed name for eg. button1
      // Whereas .component.name holds the default component name without any computation for eg. Button
      // Also .name is undefined when we reload app and fetch components from the backend. Hence below mentioned OR condition
      const initialComponentName = componentDefinition.name || componentDefinition.component.name;

      // Check if there is any existing component with the same name
      const isExistingName = Object.values(currentComponents).some(
        (component) => component.component.name === initialComponentName
      );

      // If name is valid then use the same name but if not then fallback to old flow and compute component name
      const componentName = !isExistingName
        ? initialComponentName
        : computeComponentName(utilityFuncForNameSeed(componentDefinition), currentComponents, undefined, {
            skipRegistry: isSdkComponentType(componentDefinition.component.component),
          });

      // A freshly dropped progress widget seeds its label with its own value binding. Only an empty
      // label is seeded: paste, duplicate, undo and multiplayer adds carry the author's label through.
      const getComponentProperties = (componentDefinition) => {
        const properties = componentDefinition.component.definition?.properties;
        const labelKey = PROGRESS_LABEL_KEYS[componentDefinition.component.component];
        if (labelKey && !properties?.[labelKey]?.value) {
          return {
            ...properties,
            [labelKey]: {
              value: `{{components.${componentDefinition.id}.value}}%`,
            },
          };
        }
        return properties;
      };

      const newComponent = {
        id: componentDefinition.id,
        name: componentName,
        component: {
          component: componentDefinition.component.component,
          definition: {
            general: componentDefinition.component.definition?.general,
            generalStyles: componentDefinition.component.definition?.generalStyles,
            others: componentDefinition.component.definition?.others,
            properties: getComponentProperties(componentDefinition),
            styles: componentDefinition.component.definition?.styles,
            // Most widgets have no validation config; the server stores `{}` for them, so match it here.
            validation: componentDefinition.component.definition?.validation ?? {},
          },
          name: componentName,
          displayName: componentDefinition.component.displayName,
          parent: componentDefinition.component.parent,
        },
        layouts: componentDefinition.layouts,
      };

      return [...acc, newComponent];
    }, []);
  },
  toggleComponentPermissionModal: (show) => {
    set((state) => {
      state.showComponentPermissionModal = show;
    });
  },
  setComponentPermission: (componentId, data) => {
    const { modules } = get();
    const currentPageIndex = modules.canvas.currentPageIndex;
    const component = modules.canvas.pages[currentPageIndex]?.components?.[componentId];

    if (component) {
      const updatedComponent = {
        ...component,
        permissions: data.length === 0 || data.length === undefined ? [] : [data[0]],
      };

      set((state) => {
        state.modules.canvas.pages[currentPageIndex].components[componentId] = updatedComponent;
      });
    }
  },
  computeColorForPopoverMenu: (value, meta, componentId) => {
    const { getResolvedComponent } = get();
    const component = getResolvedComponent(componentId);
    const buttonType = component?.properties?.buttonType;
    if (buttonType == 'primary') return value;
    else {
      if (meta.displayName == 'Text') {
        return value == '#FFFFFF' ? 'var(--cc-primary-text)' : value;
      } else if (meta.displayName == 'Border') {
        return value == 'var(--cc-primary-brand)' ? 'var(--cc-default-border)' : value;
      } else if (meta.displayName == 'Icon color') {
        return value == '#FFFFFF' ? 'var(--cc-default-icon)' : value;
      }
    }
    return value;
  },
  performDeletionUpdationAndCreationOfComponentsInPages: (pagesInfo, moduleId = 'canvas') => {
    const {
      deleteComponents,
      getCurrentPageId,
      setComponentPropertyByComponentIds,
      addComponentToCurrentPage,
      deletePage,
    } = get();

    const currentPageId = getCurrentPageId(moduleId);

    Object.entries(pagesInfo).forEach(([action, pages]) => {
      switch (action) {
        case 'create': {
          if (!(Array.isArray(pages) && pages.length)) return;

          const formattedPages = pages.map((page) => {
            if (page.components) {
              return {
                ...page,
                components:
                  page.components?.create?.reduce((componentMapById, comp) => {
                    const { id, component, layouts } = comp;

                    if (id) {
                      componentMapById[id] = {
                        id,
                        component,
                        layouts,
                        name: component?.name ?? '',
                      };
                    }

                    return componentMapById;
                  }, {}) ?? {},
              };
            }

            return { ...page, components: {} };
          });

          set(
            (state) => {
              state.modules[moduleId].pages.push(...formattedPages);
            },
            false,
            'addNewPages'
          );
          break;
        }
        case 'update': {
          if (pages?.length) {
            pages.forEach((item) => {
              if (item?.id) {
                const { components, ...restOfPageProperties } = item;

                if (item.id === currentPageId) {
                  const componentIdsToDelete = Array.isArray(components?.delete) ? components.delete : [];

                  const componentsToUpdate =
                    components?.update?.reduce((acc, comp) => {
                      acc[comp.id] = comp;
                      return acc;
                    }, {}) ?? {};

                  // Convert create operations format to match addComponentToCurrentPage expectations
                  const componentsToCreate = (components?.create ?? []).map((component) => ({
                    id: component.id,
                    name: component.component?.name,
                    component: component.component,
                    layouts: component.layouts,
                  }));

                  // Update page properties except components
                  set(
                    (state) => {
                      const page = state.modules[moduleId].pages.find((p) => p.id === item.id);

                      if (page) Object.assign(page, restOfPageProperties);
                    },
                    false,
                    'updateCurrentPageProperties'
                  );

                  // Delete Components
                  componentIdsToDelete.length &&
                    deleteComponents(componentIdsToDelete, moduleId, {
                      saveAfterAction: false,
                    });

                  // Update Components
                  !isEmpty(componentsToUpdate) &&
                    setComponentPropertyByComponentIds(componentsToUpdate, moduleId, { saveAfterAction: false });

                  // Create Components
                  componentsToCreate.length &&
                    addComponentToCurrentPage(componentsToCreate, moduleId, {
                      saveAfterAction: false,
                      skipFormUpdate: true,
                    });
                } else {
                  const componentIdsToDelete = Array.isArray(components?.delete) ? components.delete : [];
                  const componentsToUpdate = components?.update ?? [];
                  const componentsToCreate = components?.create ?? [];

                  set(
                    (state) => {
                      const pageToUpdate = state.modules[moduleId].pages.find((p) => p.id === item.id) ?? null;

                      if (!pageToUpdate) return;

                      // Update page properties except components
                      Object.assign(pageToUpdate, restOfPageProperties);

                      if (!pageToUpdate.components) pageToUpdate.components = {};
                      const componentsInState = pageToUpdate.components;

                      // Delete components
                      componentIdsToDelete.forEach((id) => {
                        delete componentsInState[id];
                      });

                      // Update components
                      componentsToUpdate.forEach((componentToUpdate) => {
                        componentsInState[componentToUpdate.id] = componentToUpdate;
                      });

                      // Create/Add components
                      componentsToCreate.forEach((component) => {
                        componentsInState[component.id] = {
                          component: component.component,
                          layouts: component.layouts,
                          id: component.id,
                          name: component.component?.name,
                        };
                      });
                    },
                    undefined,
                    'performDeletionUpdationAndCreationOfComponentsInPages'
                  );
                }
              }
            });
          }

          break;
        }
        case 'delete': {
          if (!pages?.length) return;

          pages.forEach((pageIdToDelete) => {
            deletePage(pageIdToDelete, { saveAfterAction: false });
          });

          break;
        }
        default:
          break;
      }
    });
  },
  getExposedPropertyForAdditionalActions: (componentId, indices, property, moduleId = 'canvas') => {
    const { getExposedValueOfComponent, getComponentTypeFromId, getComponentDefinition, getBaseParentId } = get();
    const component = getComponentDefinition(componentId, moduleId)?.component;
    const componentName = component?.name;
    const parentId = component?.parent;
    // Strip row suffix to get the actual ListView ID (e.g., 'listview-abc-0' → 'listview-abc')
    const baseParentId = getBaseParentId?.(parentId) || parentId;
    const parentType = getComponentTypeFromId(baseParentId);

    // Normalize indices: accept both scalar (legacy) and array (N-level) formats
    // For ListView, we use the last index (immediate parent's row index)
    const lastIndex = Array.isArray(indices) ? indices[indices.length - 1] : indices;

    // A pack or library list's rows (ToolJet.RowSlot) keep per-row values the native List view's way.
    if (parentType === 'Listview' || isSdkComponentType(parentType)) {
      let parentComponent = getExposedValueOfComponent(baseParentId, moduleId);
      if (lastIndex == null) {
        return undefined;
      }
      // For nested Listviews (Listview-inside-Listview), the parent Listview's
      // exposed value is itself an array indexed by outer-row indices — each
      // outer-row entry holds a separate `{ children: [...] }` structure for
      // that row's copy of the inner Listview. Walk through every index
      // except the last to reach the correct leaf, then index `children`
      // with the last (immediate-row) index. Without this traversal the
      // lookup falls through at the array level and returns undefined, which
      // makes callers like `resolveContainerHeight` (Accordion's
      // `isExpanded` check) treat the component as its default state
      // (expanded) regardless of actual runtime state.
      const outerIndices = Array.isArray(indices) ? indices.slice(0, -1) : [];
      for (const idx of outerIndices) {
        parentComponent = parentComponent?.[idx];
        if (parentComponent == null) {
          return undefined;
        }
      }
      const subcontainerParentComponent = parentComponent?.children?.[lastIndex];
      return subcontainerParentComponent?.[componentName]?.[property];
    } else if (parentType === 'Form') {
      const parentComponent = getExposedValueOfComponent(baseParentId, moduleId);
      const subcontainerParentComponent = parentComponent?.children?.[componentName];
      return subcontainerParentComponent?.[property];
    } else {
      const componentExposedProperty = getExposedValueOfComponent(componentId, moduleId)?.[property];
      return componentExposedProperty;
    }
  },

  getCurrentAdditionalActionValue: (
    componentId,
    subContainerIndex,
    property,
    fallbackProperty,
    moduleId = 'canvas'
  ) => {
    const { getResolvedComponent, getExposedPropertyForAdditionalActions } = get();
    const component = getResolvedComponent(componentId, subContainerIndex, moduleId);
    const componentExposedProperty = getExposedPropertyForAdditionalActions(
      componentId,
      subContainerIndex,
      property,
      moduleId
    );
    if (componentExposedProperty !== undefined) return componentExposedProperty;
    return component?.properties?.[fallbackProperty] || component?.styles?.[fallbackProperty];
  },
  getComponentAlignment: (componentId, moduleId = 'canvas') => {
    const { getResolvedComponent } = get();
    const component = getResolvedComponent(componentId, null, moduleId);
    return component?.styles?.alignment;
  },
  getComponentLabel: (componentId, moduleId = 'canvas') => {
    const { getResolvedComponent } = get();
    const component = getResolvedComponent(componentId, null, moduleId);
    return component?.properties?.label;
  },
});
