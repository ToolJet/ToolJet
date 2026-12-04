import useStore from '@/AppBuilder/_stores/store';
import { APP_ACTION_SIGNATURES, QUERY_FUNCTION_SIGNATURES } from './appActionSignatures';
import { pathFor } from './references';
import type { FieldContext } from './fieldContext';
import { signatureFor, signatureForReference } from './signatures';
import type { CodeHinterDiagnostic, Reference } from './types';
import { valueAt } from './values';

const declaredAction = () => undefined;
const knownActions = Object.fromEntries(Object.keys(APP_ACTION_SIGNATURES).map((name) => [name, declaredAction]));

export function isSecretPath(ref: Reference): boolean {
  return (
    (ref.namespace === 'secrets' && ref.segments.length > 0) ||
    (ref.namespace === 'globals' && ref.segments[0]?.name === 'server' && ref.segments.length > 1)
  );
}

export function getRuntimeValues(context: FieldContext): Record<string, unknown> {
  const store = useStore.getState();
  if (!store.resolvedStore.modules[context.moduleId]) return context.values;
  const resolved = store.getResolvedState(context.moduleId);
  const components = Object.fromEntries(
    context.componentNames().map((name) => {
      const item = valueAt(resolved.components, name);
      return [name, Array.isArray(item) ? item[0] : item];
    })
  );
  const queries = Object.fromEntries(context.queryNames().map((name) => [name, valueAt(resolved.queries, name)]));
  const result = { ...resolved, components, queries, ...context.values, actions: knownActions };
  if (context.roots.has('secrets')) {
    const secrets = store.getSecrets(context.moduleId) ?? {};
    const names = Array.isArray(secrets) ? secrets.map((secret) => secret.name).filter(Boolean) : Object.keys(secrets);
    result.secrets = Object.fromEntries(names.map((name: string) => [name, undefined]));
    const globals = result.globals ?? {};
    if (store.license?.featureAccess?.serverSideGlobalResolve) {
      const server = Object.fromEntries(Object.keys(globals).map((key) => [key, undefined]));
      result.globals = { ...globals, server };
    }
  }
  return result;
}

export function readReference(ref: Reference, values: Record<string, unknown>, exemplar = false): unknown {
  if (ref.computed || isSecretPath(ref)) return undefined;
  return ref.segments.reduce<unknown>(
    (value, { name }) => {
      if (exemplar && Array.isArray(value) && typeof name === 'number') return valueAt(value, 0);
      return valueAt(value, name);
    },
    valueAt(values, ref.namespace)
  );
}

export function entriesAt(ref: Reference, values: Record<string, unknown>, context: FieldContext): [string, unknown][] {
  const value = readReference(ref, values, true);
  // Array entries are addressed by index, so the list need not enumerate large result sets.
  const children = Array.isArray(value) ? value.slice(0, 30) : value;
  const entries = Object.entries(
    Object.getOwnPropertyDescriptors(children && typeof children === 'object' ? children : {})
  )
    .filter(([, descriptor]) => descriptor.enumerable && 'value' in descriptor)
    .map(([key, descriptor]): [string, unknown] => [key, descriptor.value]);

  if (context.mode === 'code' && ref.segments.length === 1) {
    const entity = String(ref.segments[0].name);
    const componentId = ref.namespace === 'components' ? context.componentIdByName(entity) : undefined;
    const actions = componentId
      ? signatureFor(componentId, context.moduleId)
      : ref.namespace === 'queries' && context.queryIdByName(entity)
        ? QUERY_FUNCTION_SIGNATURES
        : {};
    const methods = new Set(entries.map(([key]) => key));
    for (const key of Object.keys(actions)) if (!methods.has(key)) entries.push([key, declaredAction]);
  }
  return entries.filter(([key]) => !(ref.namespace === 'queries' && ref.segments.length === 1 && key === 'abort'));
}

export function inspectorPathFor(ref: Reference, context: FieldContext, owner: Document): string | undefined {
  if (
    owner !== document ||
    ref.computed ||
    isSecretPath(ref) ||
    !['components', 'queries', 'globals', 'constants', 'variables', 'page'].includes(ref.namespace) ||
    (context.buildMode === 'code' && ref.namespace === 'components' && ref.segments[0]?.name === 'app') ||
    signatureForReference(ref, context)
  )
    return;
  return pathFor(ref);
}

export function warningInspectorPathFor(
  diagnostic: CodeHinterDiagnostic,
  context: FieldContext,
  owner: Document
): string | undefined {
  const reference = diagnostic.reference;
  if (!reference) return;
  const count = Math.max(0, reference.segments.length - 1);
  const parent = { ...reference, call: undefined, segments: reference.segments.slice(0, count) };
  return inspectorPathFor(parent, context, owner);
}
