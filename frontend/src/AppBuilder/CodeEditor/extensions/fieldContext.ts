import useStore from '@/AppBuilder/_stores/store';
import { componentTypeDefinitionMap } from '@/AppBuilder/WidgetManager';
import { isQueryLibraryMode } from '@/AppBuilder/_stores/slices/queryLibrarySlice';
import { isBindingStrictMode } from '../utils';
import { signatureFor } from './signatures';
import { readVariableWrites } from './variableWrites';
import { rootsFor } from './references';
import type { EditorMode, RootKind, Signature } from './types';

const rowKeys = ['listItem', 'cardData', 'rowData', 'cellValue'];
// Enable once the four-week Cloud rollout meets the warning health thresholds.
const RELEASE_SECOND_WAVE_WARNINGS = false;

type ComponentWarningInfo = {
  kind: string;
  exposed: string[];
  actions: Record<string, Signature>;
  properties: string[];
  runtime: unknown;
  emptyListRow?: boolean;
};

type NameMap = Record<string, string>;
type Page = { id: string; name: string; components?: Record<string, { component: { name: string } }> };

export type FieldInput = {
  mode: EditorMode;
  lang?: string;
  moduleId?: string;
  isModule?: boolean;
  componentId?: string;
  queryId?: string;
  fieldKey?: string;
  parameters?: Record<string, unknown>;
  rowValues?: Record<string, unknown>;
  scopedValues?: Record<string, unknown>;
  queryManager?: boolean;
};

export type FieldContext = {
  mode: EditorMode;
  lang?: string;
  moduleId: string;
  rootKind: RootKind;
  roots: Set<string>;
  surface: 'property_field' | 'query_field' | 'js_editor';
  ownerComponentId?: string;
  entityId?: string;
  fieldKey?: string;
  appId?: string;
  versionId?: string;
  buildMode?: string;
  queryId?: string;
  values: Record<string, unknown>;
  rowNames: string[];
  strict?: boolean;
  secondWaveWarnings?: boolean;
  warningState?(): Record<string, unknown>;
  componentWarningInfo?(id: string): ComponentWarningInfo | undefined;
  variableWrites?(): ReturnType<typeof readVariableWrites>;
  componentNames(): string[];
  componentIdByName(name: string): string | undefined;
  pageOfComponent(name: string): string | null;
  queryNames(): string[];
  queryIdByName(name: string): string | undefined;
  isKnownId(namespace: 'components' | 'queries', id: string): boolean;
};

function own(map: NameMap, key: string): string | undefined {
  return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;
}

export function buildFieldContext(input: FieldInput, store = useStore.getState()): FieldContext {
  const moduleId = input.moduleId || 'canvas';
  const module = store.modules[moduleId];
  const app = store.appStore.modules[moduleId]?.app;
  const queries = store.dataQuery.queries.modules[moduleId] ?? [];
  const query = input.queryId ? queries.find(({ id }: { id: string }) => id === input.queryId) : undefined;
  const optionParameters: { name: string }[] = query?.options?.parameters ?? [];
  const parameters =
    input.parameters ??
    Object.fromEntries(Array.isArray(optionParameters) ? optionParameters.map(({ name }) => [name, undefined]) : []);
  const rowValues = { ...input.rowValues };
  if (input.componentId && module) {
    const component = store.getComponentDefinition(input.componentId, moduleId);
    const parent = component?.component?.parent;
    const ancestor = parent && store.findNearestSubcontainerAncestor(parent, moduleId);
    if (ancestor) {
      const kind = store.getComponentDefinition(ancestor, moduleId)?.component?.component?.toLowerCase();
      if (kind === 'listview' && !('listItem' in rowValues)) rowValues.listItem = undefined;
      if (kind === 'kanban' && !('cardData' in rowValues)) rowValues.cardData = undefined;
    }
  }
  const rowNames = [
    ...rowKeys.filter((name) => Object.prototype.hasOwnProperty.call(rowValues, name)),
    ...Object.keys(input.scopedValues ?? {}),
  ];
  const isCode = input.mode === 'code';
  const inQuery = Boolean(input.queryId || input.queryManager);
  const rootKind: RootKind =
    inQuery && isQueryLibraryMode(store) ? 'libraryQuery' : isCode ? 'runjs' : inQuery ? 'queryField' : 'binding';
  const componentMap: NameMap = module?.componentNameIdMapping ?? {};
  const queryMap: NameMap = module?.queryNameIdMapping ?? {};
  const queryIds: NameMap = module?.queryIdNameMapping ?? {};
  const pages: Page[] = module?.pages ?? [];
  const exposed = store.resolvedStore.modules[moduleId]?.exposedValues;
  const componentWarnings = new Map<string, ComponentWarningInfo>();
  const componentWarningInfo = (id: string): ComponentWarningInfo | undefined => {
    const cached = componentWarnings.get(id);
    if (cached) return cached;
    const current = module && store.getComponentDefinition(id, moduleId)?.component;
    if (!current) return;
    const kind = current.component;
    const definition = componentTypeDefinitionMap[kind];
    if (!definition) return;
    const ancestor = current.parent && store.findNearestSubcontainerAncestor(current.parent, moduleId);
    const parentKind = ancestor && store.getComponentDefinition(ancestor, moduleId)?.component?.component;
    const listRows =
      parentKind === 'Listview' && store.getResolvedComponent(ancestor, null, moduleId)?.properties?.data;
    const listData = Array.isArray(listRows) ? listRows : listRows?.value;
    const runtime = store.getExposedValueOfComponent(id, moduleId);
    const info = {
      kind,
      exposed: Object.keys(definition.exposedVariables ?? {}),
      actions: signatureFor(id, moduleId),
      properties: Object.keys(definition.properties ?? {}),
      runtime,
      emptyListRow:
        parentKind === 'Listview' && (Array.isArray(listData) ? !listData.length : !Object.keys(runtime).length),
    };
    componentWarnings.set(id, info);
    return info;
  };
  let variableWrites: ReturnType<typeof readVariableWrites> | undefined;

  return {
    mode: input.mode,
    lang: input.lang,
    moduleId,
    rootKind,
    roots: rootsFor({
      kind: rootKind,
      isModule: Boolean(input.isModule),
      rowNames,
      paramNames: Object.keys(parameters),
      queryHasParameters: Boolean(query?.options?.parameters?.length) || Object.keys(parameters).length > 0,
      libraryNames: Object.keys(store.jsLibraryRegistry ?? {}),
    }),
    surface: isCode ? 'js_editor' : inQuery ? 'query_field' : 'property_field',
    ownerComponentId: input.componentId,
    entityId: input.queryId ?? input.componentId,
    queryId: input.queryId,
    fieldKey: input.fieldKey,
    appId: app?.appId,
    versionId: app?.currentVersionId ?? store.currentVersionId,
    buildMode: app?.buildMode || 'visual',
    rowNames,
    strict: isBindingStrictMode(),
    secondWaveWarnings: RELEASE_SECOND_WAVE_WARNINGS,
    warningState: () => exposed ?? {},
    componentWarningInfo,
    variableWrites: () =>
      (variableWrites ??= readVariableWrites(queries, store.eventsSlice.module[moduleId]?.events, exposed)),
    values: { ...rowValues, ...input.scopedValues, ...(Object.keys(parameters).length ? { parameters } : {}) },
    componentNames: () => Object.keys(componentMap),
    componentIdByName: (name) => own(componentMap, name),
    pageOfComponent: (name) => {
      if (own(componentMap, name)) return null;
      for (const page of pages) {
        if (page.id === module?.currentPageId) continue;
        if (Object.values(page.components ?? {}).some(({ component }) => component.name === name)) return page.name;
      }
      return null;
    },
    queryNames: () => Object.keys(queryMap),
    queryIdByName: (name) => own(queryMap, name),
    isKnownId: (namespace, id) =>
      namespace === 'queries'
        ? Boolean(own(queryIds, id))
        : pages.some((page) => Object.prototype.hasOwnProperty.call(page.components ?? {}, id)),
  };
}
