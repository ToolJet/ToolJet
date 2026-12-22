import {
  validateProperties,
  generateSchemaFromValidationDefinition,
  validate,
} from '@/AppBuilder/_utils/component-properties-validation';
import { componentTypeDefinitionMap } from '@/AppBuilder/WidgetManager';
import { any } from 'superstruct';
import _ from 'lodash';
import moment from 'moment';
import { componentSource } from '@/AppBuilder/_stores/utils/logSource';
import { createTraceActions } from '@/AppBuilder/_stores/utils/traceActions';
import { resetTraceRuntimes } from '@/AppBuilder/_stores/utils/trace';

const initialState = {
  logs: [],
  unreadErrorCount: 0,
  pinned: false,
};

// The Debugger keeps the newest MAX_LOGS entries: every click and page load adds a trace, and a long session would
// otherwise grow the list (and each trace step's lookup in it) without end.
export const MAX_LOGS = 500;

const dropOldest = (state) => {
  if (state.debugger.logs.length > MAX_LOGS) state.debugger.logs.splice(MAX_LOGS);
};

export const createDebuggerSlice = (set, get) => ({
  debugger: {
    ...initialState,
    // Traces: one entry per click, page load or other trigger, listing its steps (utils/trace.ts).
    ...createTraceActions(set, get),

    clear: () => {
      // Traces still running lose their entry: forget them, so later steps don't go to an entry that is gone.
      resetTraceRuntimes();
      set(
        (state) => {
          state.debugger.logs = [];
          state.debugger.unreadErrorCount = 0;
        },
        false,
        'clearLogs'
      );
    },

    // Logs are kept newest first. Several producers (query runs, transformations, page navigation)
    // send no timestamp, so the store records when each entry arrived.
    log: (log) => {
      set(
        (state) => {
          log.page = get().getCurrentPageId('canvas');
          log.timestamp = log.timestamp ?? new Date().toISOString();
          state.debugger.logs.unshift(log);
          dropOldest(state);
          if (log.logLevel === 'error') state.debugger.unreadErrorCount++;
        },
        false,
        'log'
      );
    },

    logMultiple: (logs) => {
      set(
        (state) => {
          const page = get().getCurrentPageId('canvas');
          const timestamp = new Date().toISOString();
          state.debugger.logs.unshift(...logs.map((log) => ({ ...log, page, timestamp: log.timestamp ?? timestamp })));
          dropOldest(state);
          state.debugger.unreadErrorCount += logs.filter((log) => log.logLevel === 'error').length;
        },
        false,
        'logMultiple'
      );
    },

    resetUnreadErrorCount: () => {
      set(
        (state) => {
          state.debugger.unreadErrorCount = 0;
        },
        false,
        'resetUnreadErrorCount'
      );
    },

    setPinned: (status) =>
      set(
        (state) => {
          state.debugger.pinned = status;
        },
        false,
        'setDebuggerPinned'
      ),

    getDefaultStyles: (resolvedStyles, componentType) => {
      const getResolvedValue = get().getResolvedValue;
      const componentMeta = componentTypeDefinitionMap[componentType];
      const defaultStyles = componentMeta.definition.styles;
      const transformedStyles = { ...resolvedStyles };
      Object.keys(transformedStyles).forEach((key) => {
        if (transformedStyles[key] === '' && defaultStyles?.[key]?.value) {
          transformedStyles[key] = getResolvedValue(defaultStyles[key].value);
        }
      });
      return transformedStyles;
    },

    validateComponents: (components, moduleId = 'canvas') => {
      const validateComponent = get().debugger.validateComponent;
      const allLogs = [];
      const entries = Object.entries(components).map(([id, component]) => {
        // If component is an array, validate each component in the array and return the array
        if (Array.isArray(component)) {
          return [id, component.map((c) => validateComponent(id, c, moduleId, allLogs))];
        }
        return [id, validateComponent(id, component, moduleId, allLogs)];
      });
      // Single logMultiple call instead of one per component (avoids N Zustand set() calls)
      if (allLogs.length > 0) {
        get().debugger.logMultiple(allLogs);
      }
      return Object.fromEntries(entries);
    },

    validateComponent: (id, component, moduleId = 'canvas', logAccumulator = null) => {
      const componentDefinition = get().getComponentDefinition(id, moduleId);
      if (!componentDefinition?.component) return component;
      const componentName = componentDefinition.component.name;
      const componentType = componentDefinition.component.component;
      const componentMeta = componentTypeDefinitionMap[componentType];
      if (!componentMeta) return component;

      const [coercedProperties, allPropertyErrors] = validateProperties(
        component.properties,
        componentMeta.properties,
        'properties'
      );
      const [coercedStyles, allStyleErrors] = validateProperties(component.styles, componentMeta.styles, 'styles');
      const [coercedGeneralProperties, allGeneralPropertyErrors] = validateProperties(
        component.general,
        componentMeta.general,
        'general'
      );
      const [coercedGeneralStyles, allGeneralStyleErrors] = validateProperties(
        component.generalStyles,
        componentMeta.generalStyles,
        'generalStyles'
      );

      const allErrors = [
        ...allPropertyErrors,
        ...allStyleErrors,
        ...allGeneralPropertyErrors,
        ...allGeneralStyleErrors,
      ];

      const newComponent = {
        ...component,
        properties: coercedProperties,
        styles: coercedStyles,
        general: coercedGeneralProperties,
        generalStyles: coercedGeneralStyles,
      };

      const logs = allErrors.map((error) => ({
        page: get().getCurrentPageId('canvas'),
        type: 'component',
        kind: 'component',
        key: `${componentName} - ${error.property}`,
        componentId: id,
        source: componentSource(id, error.type, error.propertyHandle),
        strace: 'page_level',
        message: `${error.message}`,
        status: true,
        error: {
          resolvedProperty: { [error.propertyHandle]: component[error.type][error.propertyHandle] },
          effectiveProperty: { [error.propertyHandle]: newComponent[error.type][error.propertyHandle] },
          componentId: id,
        },
        logLevel: 'error',
        errorTarget: 'Component Property',
        timestamp: moment().toISOString(),
      }));

      if (logAccumulator !== null) {
        logAccumulator.push(...logs);
      } else if (logs.length > 0) {
        get().debugger.logMultiple(logs);
      }

      return newComponent;
    },

    validateProperty: (componentId, type, property, value, moduleId = 'canvas') => {
      const log = get().debugger.log;

      const componentDefinition = get().getComponentDefinition(componentId, moduleId);
      // A dependency cascade can reference a component that no longer exists in the current app —
      // e.g. a stale dependency-graph entry keyed by a previous app's component id on clone -> open
      // (before initDependencyGraph rebuilds), or a just-deleted component. Nothing to validate
      // against, so return the value unchanged instead of dereferencing undefined and throwing
      // (which the fetchApp catch swallows, blanking the editor).
      if (!componentDefinition?.component) return value;
      const componentName = componentDefinition.component.name;
      const componentType = componentDefinition.component.component;
      const componentMeta = componentTypeDefinitionMap[componentType];
      if (!componentMeta) return value;
      // Pack and custom library components declare no validation meta; their Validation section brings its own
      const validationSchema = componentMeta[type]?.[property]?.validation?.schema;

      const defaultValue = validationSchema?.defaultValue
        ? validationSchema?.defaultValue
        : validationSchema
          ? findDefault(validationSchema, value)
          : undefined;

      const schema = _.isUndefined(validationSchema) ? any() : generateSchemaFromValidationDefinition(validationSchema);

      const [valid, errors, newValue] = validate(value, schema, defaultValue);

      if (valid === false) {
        log({
          page: get().getCurrentPageId('canvas'),
          type: 'component',
          kind: 'component',
          key: `${componentName} - ${componentMeta[type][property]?.displayName}`,
          componentId: componentId,
          source: componentSource(componentId, type, property),
          strace: 'page_level',
          message: `${errors.join('.')}`,
          status: true,
          error: {
            resolvedProperty: { [property]: value },
            effectiveProperty: { [property]: defaultValue },
            componentId,
          },
          errorTarget: 'Component Property',
          logLevel: 'error',
          timestamp: moment().toISOString(),
        });

        value = defaultValue;
      } else {
        value = newValue;
      }

      return value;
    },
  },
});

function findDefault(definition, value) {
  switch (definition.type) {
    case 'string':
      return '';
    case 'number':
      return 0;
    case 'boolean':
      return value;
    case 'array':
      return [];
    case 'object':
      return {};
    case 'union':
      return findDefault(definition.schemas[0], value);
    default:
      return undefined;
  }
}
