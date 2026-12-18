import { isEntityId } from '../bindings';
import { APP_ACTION_SIGNATURES, QUERY_FUNCTION_SIGNATURES } from '../appActionSignatures';
import type { FieldContext } from '../fieldContext';
import { EXPOSED_PROPERTY_ALIASES, LATE_COMPONENT_KEYS } from '../lateComponentKeys';
import { pathFor } from '../references';
import type { CodeHinterDiagnostic, Literal, Range, Reference, Signature } from '../types';
import { closestName } from './didYouMean';
import type { Rule } from './index';

const GLOBAL_KEYS = ['currentUser', 'environment', 'mode', 'theme', 'urlparams'];
const PAGE_KEYS = ['id', 'handle', 'name', 'variables'];
const QUERY_KEYS = [
  'id',
  'data',
  'rawData',
  'isLoading',
  'error',
  'metadata',
  'abort',
  'request',
  'response',
  'responseHeaders',
];
// These supported overrides are internal and stay out of the builder-facing argument hints.
const RUNTIME_ACTION_ARG_COUNTS: Record<string, number> = {
  runQuery: 4,
  switchPage: 3,
  scrollComponentInToView: 3,
  log: 2,
  logInfo: 2,
  logError: 2,
};
// `run` also takes a callbacks object the hint leaves out.
const QUERY_RUN_ARG_COUNT = 2;
const ABORT_QUERY_SIGNATURE: Signature = { name: 'abort', says: 'Stops this query.', args: [], deprecated: false };
const DYNAMIC_COMPONENTS = new Set(['LibraryComponent', 'PackComponent']);

function keysOf(value: unknown): string[] {
  return value && typeof value === 'object' ? Object.keys(value) : [];
}

function ownValue(value: unknown, key: string): unknown {
  const descriptor = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key) : undefined;
  return descriptor?.value;
}

function entityId(ref: Reference, context: FieldContext, namespace: 'components' | 'queries'): string | undefined {
  const name = ref.segments[0]?.name;
  if (typeof name !== 'string' || ref.namespace !== namespace) return;
  if (isEntityId(name)) return context.isKnownId(namespace, name) ? name : undefined;
  return namespace === 'components' ? context.componentIdByName(name) : context.queryIdByName(name);
}

function warning(
  ruleId: string,
  ref: Reference,
  range: Range,
  segmentCount: number,
  context: FieldContext,
  message: string,
  options: { help?: string; replacement?: string | null; suffix?: string } = {}
): CodeHinterDiagnostic {
  const reference = { ...ref, segments: ref.segments.slice(0, segmentCount) };
  const namespace = ref.namespace;
  const id = namespace === 'components' || namespace === 'queries' ? entityId(ref, context, namespace) : undefined;
  const stable = id
    ? { ...reference, segments: [{ ...reference.segments[0], name: id }, ...reference.segments.slice(1)] }
    : reference;
  return {
    from: range.from,
    to: range.to,
    ruleId,
    level: 'warning',
    message,
    path: pathFor(reference) + (options.suffix ?? ''),
    ignorePath: pathFor(stable),
    ...(id
      ? { ignoreEntity: { namespace: namespace as 'components' | 'queries', id, versionId: context.versionId } }
      : {}),
    reference,
    ...(options.help ? { help: options.help } : {}),
    ...(options.replacement ? { fix: { label: 'Change to ' + options.replacement, insert: options.replacement } } : {}),
  };
}

function didYouMean(match: string | null): string | undefined {
  return match ? 'Did you mean ' + match + '?' : undefined;
}

function checkRefs(
  id: string,
  check: (ref: Reference, context: FieldContext) => CodeHinterDiagnostic | CodeHinterDiagnostic[] | undefined
): Rule {
  return { id, level: 'warning', check: (refs, context) => refs.flatMap((ref) => check(ref, context) ?? []) };
}

const unknownProperty = checkRefs('unknown-property', (ref, context) => {
  const [component, key] = ref.segments;
  if (ref.computed || typeof key?.name !== 'string' || !context.roots.has(ref.namespace)) return;
  const id = entityId(ref, context, 'components');
  const info = id && context.componentWarningInfo?.(id);
  if (!info || DYNAMIC_COMPONENTS.has(info.kind) || info.emptyListRow) return;
  const isAction = Boolean(ref.call && ref.segments.length === 2);
  const available = new Set([
    'id', // every component publishes its id
    ...info.exposed,
    ...Object.keys(info.actions),
    ...keysOf(info.runtime),
    ...(LATE_COMPONENT_KEYS[info.kind] ?? []),
  ]);
  if (available.has(key.name)) return;
  const isSetting = !isAction && info.properties.includes(key.name);
  const alias = isSetting ? EXPOSED_PROPERTY_ALIASES[info.kind]?.[key.name] : undefined;
  const candidates = isAction ? Object.keys(info.actions) : [...available];
  const match = alias && available.has(alias) ? alias : closestName(key.name, candidates);
  const help = isSetting
    ? key.name + ' is a setting.' + (match ? ' The value you can read is ' + match + '.' : '')
    : didYouMean(match);
  return warning(
    'unknown-property',
    ref,
    key,
    2,
    context,
    component.name + (isAction ? ' has no action ' : ' has no ') + key.name + (isAction ? '' : ' to read'),
    { help, replacement: match }
  );
});

const unknownKey = checkRefs('unknown-key', (ref, context) => {
  if (ref.computed || !context.warningState || !context.roots.has(ref.namespace)) return;
  let owner = ref.namespace;
  let key = ref.segments[0];
  let depth = 1;
  const state = context.warningState();
  let available: string[];
  switch (ref.namespace) {
    case 'queries': {
      const id = entityId(ref, context, 'queries');
      if (!id || !ref.segments[1]) return;
      owner = String(ref.segments[0].name);
      depth = 2;
      key = ref.segments[1];
      const runtime = ownValue(state.queries, owner) ?? ownValue(state.queries, id);
      available = [...QUERY_KEYS, ...Object.keys(QUERY_FUNCTION_SIGNATURES), ...keysOf(runtime)];
      break;
    }
    case 'globals':
      available = [...GLOBAL_KEYS, ...keysOf(state.globals), 'server'];
      break;
    case 'page':
      available = [...PAGE_KEYS, ...keysOf(state.page)];
      break;
    case 'constants':
      available = keysOf(state.constants);
      break;
    default:
      return;
  }
  if (typeof key?.name !== 'string' || available.includes(key.name)) return;
  const match = closestName(key.name, [...new Set(available)]);
  return warning('unknown-key', ref, key, depth, context, owner + ' has no ' + key.name, {
    help: didYouMean(match),
    replacement: match,
  });
});

function signatureOfCall(ref: Reference, context: FieldContext): Signature | undefined {
  if (!ref.call || ref.computed || context.strict) return;
  if (ref.namespace !== 'actions' && !context.roots.has(ref.namespace)) return;
  const [first, second] = ref.segments;
  if (!first) return;
  if (ref.namespace === 'actions' && !second)
    return ownValue(APP_ACTION_SIGNATURES, String(first.name)) as Signature | undefined;
  if (ref.segments.length !== 2) return;
  if (ref.namespace === 'queries' && entityId(ref, context, 'queries'))
    return second.name === 'abort'
      ? ABORT_QUERY_SIGNATURE
      : (ownValue(QUERY_FUNCTION_SIGNATURES, String(second.name)) as Signature | undefined);
  const id = entityId(ref, context, 'components');
  if (id) return ownValue(context.componentWarningInfo?.(id)?.actions, String(second.name)) as Signature | undefined;
}

const argumentCount = checkRefs('argument-count', (ref, context) => {
  const signature = signatureOfCall(ref, context);
  const args = ref.call?.args;
  if (!signature || signature.deprecated || !args || args.some((arg) => arg.spread)) return;
  const runtimeMax =
    ref.namespace === 'actions'
      ? RUNTIME_ACTION_ARG_COUNTS[signature.name]
      : ref.namespace === 'queries' && signature.name === 'run'
        ? QUERY_RUN_ARG_COUNT
        : undefined;
  const max = runtimeMax ?? signature.args.length;
  const min = signature.args.reduce((required, arg, index) => (arg.optional === false ? index + 1 : required), 0);
  if (args.length >= min && args.length <= max) return;
  const count = args.length < min ? min : max;
  return warning(
    'argument-count',
    ref,
    ref.segments[ref.segments.length - 1],
    ref.segments.length,
    context,
    signature.name + ' takes ' + count + (count === 1 ? ' value' : ' values'),
    { help: 'This passes ' + args.length + '.' }
  );
});

function literalType(value: Literal): string {
  if (Array.isArray(value)) return 'array';
  return value === null ? 'null' : typeof value;
}

const TYPE_COPY: Record<string, string> = {
  array: 'a list',
  boolean: 'true or false',
  number: 'a number',
  object: 'an object',
  string: 'text',
  null: 'null',
};

const argumentType = checkRefs('argument-type', (ref, context) => {
  const signature = signatureOfCall(ref, context);
  const args = ref.call?.args;
  if (!signature || signature.deprecated || !args) return;
  const spread = args.findIndex((arg) => arg.spread);
  return (spread < 0 ? args : args.slice(0, spread)).flatMap((arg, index) => {
    const expected = signature.args[index];
    if (!expected || (arg.literal === undefined && !arg.literalKind)) return [];
    const actual = arg.literalKind ?? literalType(arg.literal ?? null);
    const choices = expected.oneOf;
    if (choices?.length) {
      // `invalid-argument-choice` already reports app-action choices as Errors.
      if (ref.namespace === 'actions') return [];
      if (signature.name === 'toggleAppMode' && arg.literal === '') return [];
      if (typeof arg.literal === 'string' && choices.includes(arg.literal)) return [];
    } else if (actual === expected.type || !Object.prototype.hasOwnProperty.call(TYPE_COPY, expected.type)) return [];
    return warning(
      'argument-type',
      ref,
      arg,
      ref.segments.length,
      context,
      signature.name + ' expects ' + (choices?.join(' or ') ?? TYPE_COPY[expected.type]),
      { help: 'This passes ' + TYPE_COPY[actual] + '.', suffix: '.' + index }
    );
  });
});

const variableNeverSet = checkRefs('variable-never-set', (ref, context) => {
  if (!context.secondWaveWarnings || !context.roots.has(ref.namespace) || ref.computed) return;
  const app = ref.namespace === 'variables';
  if (!app && !(ref.namespace === 'page' && ref.segments[0]?.name === 'variables')) return;
  const depth = app ? 1 : 2;
  const key = ref.segments[depth - 1];
  if (typeof key?.name !== 'string') return;
  const writes = context.variableWrites?.();
  if (!writes || writes.computed) return;
  const names = app ? writes.variables : writes.pageVariables;
  if (names.has(key.name)) return;
  const match = closestName(key.name, [...names]);
  return warning('variable-never-set', ref, key, depth, context, 'Nothing sets ' + key.name, {
    help: didYouMean(match),
    replacement: match,
  });
});

const actionInBinding = checkRefs('action-in-binding', (ref, context) => {
  if (!context.secondWaveWarnings || context.mode !== 'binding') return;
  const signature = signatureOfCall(ref, context);
  if (!signature || signature.deprecated) return;
  return warning(
    'action-in-binding',
    ref,
    ref.segments[ref.segments.length - 1],
    ref.segments.length,
    context,
    signature.name + ' is an action. A field only reads values',
    { help: 'Call it from an event or a JS query.' }
  );
});

export const WARNING_RULES: Rule[] = [
  unknownProperty,
  unknownKey,
  argumentCount,
  argumentType,
  variableNeverSet,
  actionInBinding,
];
