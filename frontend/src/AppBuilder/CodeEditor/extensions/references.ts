import { parseExpressionAt } from 'acorn';
import type { SyntaxNode, Tree } from '@lezer/common';
import { LIBRARY_SCOPE } from '@/AppBuilder/_utils/libraryScope';
import { parseRegion, regionsFor } from './bindings';
import type { EditorMode, Literal, Range, Reference, RootContext, Segment } from './types';

export const NAMESPACES = ['components', 'queries', 'variables', 'page', 'globals', 'constants'] as const;
const runJsRoots = [
  'actions',
  'axios',
  'setTimeout',
  'setInterval',
  'clearTimeout',
  'clearInterval',
  'requestAnimationFrame',
  'cancelAnimationFrame',
];

export function rootsFor(context: RootContext): Set<string> {
  // A Query Library query is cut off from the app. `secrets` is allowed in a template, as addToLibrary does.
  if (context.kind === 'libraryQuery') {
    return new Set<string>([...LIBRARY_SCOPE, 'input', 'parameters', 'secrets', ...context.paramNames]);
  }
  const roots = new Set<string>([...NAMESPACES, 'moment', '_', ...context.rowNames, ...context.paramNames]);
  if (context.isModule) roots.add('input');
  if (context.kind === 'queryField') roots.add('secrets');
  if (context.kind === 'runjs') for (const name of [...runJsRoots, ...context.libraryNames]) roots.add(name);
  if (context.kind !== 'binding' && context.queryHasParameters) roots.add('parameters');
  return roots;
}

const read = (text: string, node: SyntaxNode, offset: number): string =>
  text.slice(offset + node.from, offset + node.to);

function childrenOf(node: SyntaxNode): SyntaxNode[] {
  const children: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) children.push(child);
  return children;
}

function literalValue(text: string, node: SyntaxNode, offset: number): Literal | undefined {
  const raw = read(text, node, offset);
  switch (node.name) {
    case 'String':
    case 'Number':
      try {
        const syntax = parseExpressionAt(raw, 0, { ecmaVersion: 'latest' });
        if (
          syntax.type === 'Literal' &&
          'value' in syntax &&
          (typeof syntax.value === 'string' || typeof syntax.value === 'number')
        )
          return syntax.value;
      } catch {
        // The editor parser can produce incomplete literal nodes while typing.
      }
      return undefined;
    case 'BooleanLiteral':
      return raw === 'true';
    case 'null':
      return null;
    case 'UnaryExpression': {
      const child = node.lastChild;
      const value = child && literalValue(text, child, offset);
      return typeof value === 'number' && (raw.startsWith('-') || raw.startsWith('+'))
        ? raw[0] === '-'
          ? -value
          : value
        : undefined;
    }
    case 'ArrayExpression': {
      const elements = childrenOf(node).filter(
        ({ name }) => !['[', ']', ',', 'LineComment', 'BlockComment'].includes(name)
      );
      const values = elements.map((element) => literalValue(text, element, offset));
      return values.every((value) => value !== undefined) ? (values as Literal[]) : undefined;
    }
    case 'ObjectExpression': {
      const entries: [string, Literal][] = [];
      for (const property of childrenOf(node)) {
        if (['{', '}', ',', 'LineComment', 'BlockComment'].includes(property.name)) continue;
        const key = property.firstChild;
        const value = property.lastChild;
        if (property.name !== 'Property' || !key || !value || !property.getChild(':')) return undefined;
        const name = key.name === 'PropertyDefinition' ? read(text, key, offset) : literalValue(text, key, offset);
        const member = literalValue(text, value, offset);
        if ((typeof name !== 'string' && typeof name !== 'number') || member === undefined) return undefined;
        entries.push([String(name), member]);
      }
      return Object.fromEntries(entries);
    }
    default:
      return undefined;
  }
}

const functionNodes = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunction', 'MethodDeclaration']);
const blockNodes = new Set(['Block', 'ForStatement', 'ForInStatement', 'ForOfStatement', 'SwitchBody', 'CatchClause']);

function scopeOf(name: SyntaxNode, root: SyntaxNode): SyntaxNode {
  let declaration = name.parent;
  while (
    declaration &&
    ['PatternProperty', 'ObjectPattern', 'ArrayPattern', 'AssignPattern'].includes(declaration.name)
  ) {
    declaration = declaration.parent;
  }
  if (!declaration) return root;
  if (declaration.name === 'ParamList') return declaration.parent ?? root;
  if (declaration.name === 'CatchClause') return declaration;
  if (declaration.name === 'FunctionExpression' || declaration.name === 'ClassExpression') return declaration;

  const functionScoped = declaration.name === 'VariableDeclaration' && declaration.firstChild?.name === 'var';
  for (let node = declaration.parent; node; node = node.parent) {
    if (functionNodes.has(node.name) || (!functionScoped && blockNodes.has(node.name))) return node;
  }
  return root;
}

function collectLocals(tree: Tree, text: string, offset: number): Map<string, Range[]> {
  const locals = new Map<string, Range[]>();
  tree.iterate({
    enter(ref) {
      let name: SyntaxNode | null = ref.node;
      if (ref.name === 'PatternProperty') {
        if (name.getChild(':')) return;
        name = name.getChild('PropertyName');
      } else if (ref.name !== 'VariableDefinition') return;
      if (!name) return;
      const key = read(text, name, offset);
      const scope = scopeOf(name, tree.topNode);
      const ranges = locals.get(key) ?? [];
      ranges.push({ from: scope.from, to: scope.to });
      locals.set(key, ranges);
    },
  });
  return locals;
}

function memberSegment(node: SyntaxNode, text: string, offset: number): Segment | undefined {
  const bracket = node.getChild('[');
  const key = bracket?.nextSibling ?? node.getChild('PropertyName');
  if (!key) return undefined;
  if (!bracket) {
    const name = read(text, key, offset);
    if (!name) return undefined;
    return { name, from: offset + key.from, to: offset + key.to };
  }
  const name = literalValue(text, key, offset);
  if (typeof name !== 'string' && typeof name !== 'number') return undefined;
  const pad = typeof name === 'string' ? 1 : 0;
  return { name, from: offset + key.from + pad, to: offset + key.to - pad };
}

function callArguments(node: SyntaxNode, text: string, offset: number): NonNullable<Reference['call']>['args'] {
  const args = node.getChild('ArgList');
  if (!args) return [];
  const result: NonNullable<Reference['call']>['args'] = [];
  let spread = false;
  for (const child of childrenOf(args)) {
    if (child.type.isError || ['(', ')', ',', 'LineComment', 'BlockComment'].includes(child.name)) continue;
    if (child.name === 'Spread') {
      spread = true;
      continue;
    }
    const literal = literalValue(text, child, offset);
    const literalKind =
      child.name === 'ArrayExpression' ? 'array' : child.name === 'ObjectExpression' ? 'object' : undefined;
    const pad = child.name === 'String' ? 1 : 0;
    result.push({
      from: offset + child.from + pad,
      to: offset + child.to - pad,
      ...(literal !== undefined ? { literal } : literalKind ? { literalKind } : {}),
      ...(spread ? { spread: true } : {}),
    });
    spread = false;
  }
  return result;
}

export function referencesIn(tree: Tree, text: string, offset: number): Reference[] {
  const locals = collectLocals(tree, text, offset);
  const references: Reference[] = [];
  tree.iterate({
    enter(ref) {
      if (ref.name !== 'VariableName') return;
      const namespace = read(text, ref.node, offset);
      if (locals.get(namespace)?.some(({ from, to }) => from <= ref.from && ref.to <= to)) return;
      const reference: Reference = {
        namespace,
        from: offset + ref.from,
        to: offset + ref.to,
        segments: [],
        computed: false,
      };

      let object = ref.node;
      let parent = object.parent;
      while (
        parent?.name === 'ParenthesizedExpression' ||
        (parent?.name === 'MemberExpression' &&
          parent.firstChild?.from === object.from &&
          parent.firstChild?.to === object.to)
      ) {
        if (parent.name === 'MemberExpression' && !reference.computed) {
          const segment = memberSegment(parent, text, offset);
          if (segment) reference.segments.push(segment);
          else if (parent.getChild('[')) reference.computed = true;
        }
        object = parent;
        parent = object.parent;
      }
      if (parent?.name === 'CallExpression' && parent.firstChild?.to === object.to) {
        reference.call = { args: callArguments(parent, text, offset) };
      }
      references.push(reference);
    },
  });
  return references;
}

export function walkReferences(text: string, mode: EditorMode): Reference[] {
  return regionsFor(text, mode).flatMap((region) => {
    const { tree, offset } = parseRegion(text, region, mode);
    return referencesIn(tree, text, offset);
  });
}

export function pathFor(ref: Reference, count = ref.segments.length): string {
  return ref.segments.slice(0, count).reduce((path, { name }) => {
    if (typeof name === 'number') return `${path}[${name}]`;
    return /^[A-Za-z_$][\w$]*$/.test(name) ? `${path}.${name}` : `${path}[${JSON.stringify(name)}]`;
  }, ref.namespace);
}
