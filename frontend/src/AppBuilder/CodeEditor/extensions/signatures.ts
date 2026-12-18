import useStore from '@/AppBuilder/_stores/store';
import { useCustomComponentLibrariesStore } from '@/_stores/customComponentLibrariesStore';
import { useBuiltinPacksStore } from '@/_stores/builtinPacksStore';
import {
  resolveComponentActions,
  type ComponentAction,
} from '@/AppBuilder/RightSideBar/Inspector/resolveComponentActions';
import { APP_ACTION_SIGNATURES, QUERY_FUNCTION_SIGNATURES } from './appActionSignatures';
import type { FieldContext } from './fieldContext';
import type { Reference, Signature } from './types';

const controlTypes: Record<string, string> = { toggle: 'boolean', number: 'number', color: 'string', select: 'string' };

export function signatureFromAction(action: ComponentAction): Signature {
  return {
    name: action.handle,
    says: action.displayName,
    deprecated: /deprecated/i.test(action.displayName),
    args: (action.params ?? []).map((param) => {
      const options =
        param.type === 'select' && Array.isArray(param.options)
          ? param.options.map((option) => option?.value).filter((value): value is string => typeof value === 'string')
          : [];
      return {
        // A param with no handle, or named after its own action (`setLoading(setLoading)`), says nothing: call it `value`.
        name: param.argName ?? (!param.handle || param.handle === action.handle ? 'value' : param.handle),
        type: param.jsType ?? controlTypes[param.type ?? ''] ?? 'any',
        ...(param.optional !== undefined ? { optional: param.optional } : {}),
        ...(options.length ? { oneOf: options } : {}),
      };
    }),
  };
}

export function signatureFor(componentId: string, moduleId = 'canvas'): Record<string, Signature> {
  const store = useStore.getState();
  const definition = store.modules[moduleId] && store.getComponentDefinition(componentId, moduleId);
  const actions = resolveComponentActions(definition, {
    libraryManifests: useCustomComponentLibrariesStore.getState().manifests,
    packManifests: useBuiltinPacksStore.getState().manifests,
    libraryPins: store.globalSettings?.customComponentLibraries,
  });
  return Object.fromEntries(actions.map((action) => [action.handle, signatureFromAction(action)]));
}

export function signatureForReference(reference: Reference, context: FieldContext): Signature | undefined {
  if (reference.computed) return;
  const lookup = (items: Record<string, Signature>, name: string | number): Signature | undefined =>
    Object.prototype.hasOwnProperty.call(items, name) ? items[name] : undefined;
  const [entity, method] = reference.segments;
  if (reference.namespace === 'actions' && reference.segments.length === 1) {
    return lookup(APP_ACTION_SIGNATURES, entity.name);
  }
  if (reference.segments.length !== 2) return;
  if (reference.namespace === 'queries' && context.queryIdByName(String(entity.name))) {
    return lookup(QUERY_FUNCTION_SIGNATURES, method.name);
  }
  if (reference.namespace === 'components') {
    const id = context.componentIdByName(String(entity.name));
    if (id) return lookup(signatureFor(id, context.moduleId), method.name);
  }
}

export function signatureLabel(signature: Signature): string {
  return signature.name + '(' + signature.args.map(({ name }) => name).join(', ') + ')';
}
