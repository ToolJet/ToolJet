import { isQueryRunnable } from '@/_helpers/utils';
import useStore from '@/AppBuilder/_stores/store';
import type { FieldContext } from './fieldContext';
import { getRuntimeValues, isSecretPath, readReference } from './runtimeValues';
import type { Reference } from './types';
import { describeValue, valueAt } from './values';

type QueryButton = {
  label: string;
  confirmation(): string | undefined;
  isRunning(): boolean;
  run(): Promise<unknown> | undefined;
};

export type Note = { id: string; text: string; help?: string; button?: QueryButton };

function runButton(queryId: string, queryName: string, context: FieldContext): QueryButton | undefined {
  const { moduleId } = context;
  const store = useStore.getState();
  const findQuery = () =>
    (useStore.getState().dataQuery.queries.modules[moduleId] ?? []).find((item: { id: string }) => item.id === queryId);
  const query = findQuery();
  if (
    !query ||
    !isQueryRunnable(query) ||
    query.status === 'draft' ||
    (context.buildMode === 'code' && ['runjs', 'runpy'].includes(query.kind))
  )
    return;
  const disabled = store.getResolvedValue(query.options?.disableQuery, {}, moduleId);
  if (disabled) return;
  return {
    label: 'Run ' + queryName,
    confirmation() {
      const liveQuery = findQuery();
      return liveQuery && useStore.getState().getResolvedValue(liveQuery.options?.requestConfirmation, {}, moduleId)
        ? undefined
        : 'Run ' + queryName + ' now?';
    },
    isRunning: () =>
      Boolean(useStore.getState().resolvedStore.modules[moduleId]?.exposedValues?.queries?.[queryId]?.isLoading),
    run() {
      const liveQuery = findQuery();
      if (!liveQuery || liveQuery.status === 'draft' || !isQueryRunnable(liveQuery)) return;
      return useStore
        .getState()
        .queryPanel.runQuery(
          queryId,
          liveQuery.name,
          undefined,
          'edit',
          undefined,
          undefined,
          undefined,
          false,
          false,
          moduleId
        );
    },
  };
}

export function notesFor(
  ref: Reference,
  segmentIndex: number,
  context: FieldContext,
  values = getRuntimeValues(context)
): Note[] {
  if (ref.computed || isSecretPath(ref)) return [];
  const path = { ...ref, segments: ref.segments.slice(0, segmentIndex + 1) };
  const entity = ref.segments[0]?.name;
  if (ref.namespace === 'queries' && segmentIndex >= 0 && typeof entity === 'string') {
    const queryId = context.queryIdByName(entity);
    if (queryId && !useStore.getState().hasQueryRun(queryId, context.moduleId)) {
      return [
        {
          id: 'query-not-run-yet',
          text: segmentIndex === 0 ? "Hasn't run yet" : 'Empty until the query runs',
          button: runButton(queryId, entity, context),
        },
      ];
    }
  }
  if (
    ref.namespace === 'components' &&
    segmentIndex >= 0 &&
    typeof entity === 'string' &&
    context.surface !== 'property_field'
  ) {
    const page = context.pageOfComponent(entity);
    if (page)
      return [
        {
          id: 'component-on-other-page',
          text: entity + ' is on the ' + page + ' page',
          help: 'It is empty while you are on this page.',
        },
      ];
  }
  if (describeValue(readReference(path, values)).kind !== 'empty') return [];
  let value = valueAt(values, path.namespace);
  let emptyAt = path.namespace;
  for (const { name } of path.segments) {
    if (describeValue(value).kind === 'empty') {
      return [{ id: 'empty-right-now', text: 'Empty because ' + emptyAt + ' is empty right now' }];
    }
    value = valueAt(value, name);
    emptyAt = String(name);
  }
  return [{ id: 'empty-right-now', text: 'Empty right now' }];
}
