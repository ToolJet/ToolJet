import { isEntityId } from '../bindings';
import type { FieldContext } from '../fieldContext';
import { NAMESPACES, pathFor } from '../references';
import type { CodeHinterDiagnostic, Level, Range, Reference } from '../types';
import { closestName } from './didYouMean';
import { invalidArgumentChoices } from './invalidArgumentChoice';

export { closestName } from './didYouMean';

export type Rule = {
  id: string;
  level: Level;
  check(refs: Reference[], context: FieldContext, syntaxErrors: Range[]): CodeHinterDiagnostic[];
};

export function error(
  ruleId: string,
  range: Range,
  path: string,
  message: string,
  help?: string,
  replacement?: string | null
): CodeHinterDiagnostic {
  return {
    ruleId,
    level: 'error',
    from: range.from,
    to: range.to,
    path,
    message,
    ...(help ? { help } : {}),
    ...(replacement ? { fix: { label: 'Change to ' + replacement, insert: replacement } } : {}),
  };
}

const APP_ROOTS: string[] = [...NAMESPACES, 'actions'];

// App state a Query Library query cannot read: `components`, `queries`, `variables`, `page`, `actions`.
const outsideLibrary = (ref: Reference, context: FieldContext): boolean =>
  context.rootKind === 'libraryQuery' && APP_ROOTS.includes(ref.namespace) && !context.roots.has(ref.namespace);

// Every other rule skips a reference `outside-library-scope` already reports, so it gets one Error, not two.
function checkRefs(
  id: string,
  check: (ref: Reference, context: FieldContext) => CodeHinterDiagnostic | undefined
): Rule {
  return {
    id,
    level: 'error',
    check: (refs, context) => refs.flatMap((ref) => (outsideLibrary(ref, context) ? [] : (check(ref, context) ?? []))),
  };
}

const syntax: Rule = {
  id: 'syntax',
  level: 'error',
  check: (_refs, context, errors) =>
    context.lang === 'sql' ? [] : errors.map((range) => error('syntax', range, '', "This code isn't finished")),
};

const mistypedNamespace = checkRefs('misspelled-namespace', (ref, context) => {
  const { namespace } = ref;
  if (
    context.roots.has(namespace) ||
    namespace in globalThis ||
    ['secrets', 'input', 'parameters', 'listItem', 'cardData', 'rowData', 'cellValue'].includes(namespace)
  )
    return;
  const match = closestName(
    namespace,
    APP_ROOTS.filter((name) => context.rootKind !== 'libraryQuery' || context.roots.has(name))
  );
  if (match)
    return error(
      'misspelled-namespace',
      ref,
      namespace,
      namespace + " isn't something you can read",
      'Did you mean ' + match + '?',
      match
    );
});

const deleted = checkRefs('deleted-reference', (ref, context) => {
  const { namespace } = ref;
  const segment = ref.segments[0];
  if (
    (namespace !== 'components' && namespace !== 'queries') ||
    typeof segment?.name !== 'string' ||
    !isEntityId(segment.name) ||
    context.isKnownId(namespace, segment.name)
  )
    return;
  const entity = namespace === 'components' ? 'component' : 'query';
  return error(
    'deleted-reference',
    segment,
    pathFor(ref, 1),
    'This points to a ' + entity + ' that was deleted',
    'Pick another one, or remove this reference.'
  );
});

const unknownComponent = checkRefs('unknown-component', (ref, context) => {
  const segment = ref.segments[0];
  if (
    ref.namespace !== 'components' ||
    typeof segment?.name !== 'string' ||
    isEntityId(segment.name) ||
    context.componentIdByName(segment.name) ||
    context.pageOfComponent(segment.name)
  )
    return;
  const match = closestName(segment.name, context.componentNames());
  return error(
    'unknown-component',
    segment,
    pathFor(ref, 1),
    'No component is named ' + segment.name,
    match ? 'Did you mean ' + match + '?' : undefined,
    match
  );
});

const unknownQuery = checkRefs('unknown-query', (ref, context) => {
  const method = ref.segments[0];
  const arg = ref.call?.args[0];
  const isQueryAction =
    ref.namespace === 'actions' && (method?.name === 'runQuery' || method?.name === 'resetQuery') && !arg?.spread;
  const target = isQueryAction ? arg : method;
  const name = isQueryAction ? arg?.literal : method?.name;
  if (
    (ref.namespace !== 'queries' && !isQueryAction) ||
    !target ||
    typeof name !== 'string' ||
    isEntityId(name) ||
    context.queryIdByName(name)
  )
    return;
  const match = closestName(name, context.queryNames());
  return error(
    'unknown-query',
    target,
    'queries.' + name,
    'No query is named ' + name,
    match ? 'Did you mean ' + match + '?' : undefined,
    match
  );
});

const otherPage = checkRefs('component-on-other-page', (ref, context) => {
  const segment = ref.segments[0];
  if (
    context.surface !== 'property_field' ||
    ref.namespace !== 'components' ||
    typeof segment?.name !== 'string' ||
    isEntityId(segment.name) ||
    context.componentIdByName(segment.name)
  )
    return;
  const page = context.pageOfComponent(segment.name);
  if (page)
    return error(
      'component-on-other-page',
      segment,
      pathFor(ref, 1),
      segment.name + ' is on the ' + page + ' page',
      'A component can only read components on its own page.'
    );
});

const outsideLibraryScope: Rule = {
  id: 'outside-library-scope',
  level: 'error',
  check: (refs, context) =>
    refs
      .filter((ref) => outsideLibrary(ref, context))
      .map((ref) =>
        error(
          'outside-library-scope',
          { from: ref.from, to: ref.from + ref.namespace.length },
          ref.namespace,
          "A library query can't read " + ref.namespace,
          'It can read constants, globals, input and parameters.'
        )
      ),
};

export const PHASE_1_RULES: Rule[] = [
  syntax,
  mistypedNamespace,
  deleted,
  unknownComponent,
  unknownQuery,
  otherPage,
  outsideLibraryScope,
  {
    id: 'invalid-argument-choice',
    level: 'error',
    check: (refs) => invalidArgumentChoices(refs),
  },
];
