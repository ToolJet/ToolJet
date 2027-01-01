import { javascriptLanguage } from '@codemirror/lang-javascript';
import type { EditorMode, Range } from './types';

export type Region = Range;

const codeParser = javascriptLanguage.parser.configure({ dialect: 'jsx' });
const bindingParser = codeParser.configure({ top: 'SingleExpression' });

const entityId = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const rawId = new RegExp(`(\\b(?:components|queries)\\??\\.)${entityId}(?![\\w$-])`, 'gi');
const idPattern = new RegExp(`^${entityId}$`, 'i');
export const isEntityId = (name: string): boolean => idPattern.test(name);

function afterString(text: string, start: number): number {
  const quote = text[start];
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === quote) return i + 1;
    else if (quote === '`' && text.startsWith('${', i)) {
      const end = closingBrace(text, i + 2, false);
      if (end < 0) return text.length;
      i = end;
    }
  }
  return text.length;
}

function afterRegExp(text: string, start: number): number {
  let inClass = false;
  for (let i = start + 1; i < text.length && text[i] !== '\n' && text[i] !== '\r'; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '[') inClass = true;
    else if (text[i] === ']') inClass = false;
    else if (text[i] === '/' && !inClass) return i + 1;
  }
  return start + 1;
}

function closingBrace(text: string, start: number, binding: boolean): number {
  let depth = 0;
  let previous = '';
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (/\s/.test(char)) continue;
    if (char === '"' || char === "'" || char === '`') {
      i = afterString(text, i) - 1;
      previous = 'value';
    } else if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) return -1;
      i = end + 1;
    } else if (text.startsWith('//', i)) {
      while (i < text.length && text[i] !== '\n' && text[i] !== '\r') i++;
    } else if (char === '/' && (!previous || /[[(,:;=!?{&|~^]/.test(previous))) {
      i = afterRegExp(text, i) - 1;
      previous = 'value';
    } else {
      if (char === '{') depth++;
      if (char === '}') {
        if (depth > 0) depth--;
        else if (!binding || text[i + 1] === '}') return i;
      }
      previous = char;
    }
  }
  return -1;
}

export function findBindings(text: string): Region[] {
  const regions: Region[] = [];
  let start = text.indexOf('{{');
  while (start >= 0) {
    const from = start + 2;
    const to = closingBrace(text, from, true);
    if (to < 0) break;
    regions.push({ from, to });
    start = text.indexOf('{{', to + 2);
  }
  return regions;
}

export function regionsFor(text: string, mode: EditorMode): Region[] {
  return mode === 'binding' ? findBindings(text) : [{ from: 0, to: text.length }];
}

export function parseRegion(text: string, region: Region, mode: EditorMode) {
  // Legacy saved paths can contain a deleted ID after a dot. Keep its length so all node ranges still use the original text.
  const source = text
    .slice(region.from, region.to)
    .replace(rawId, (match: string, prefix: string) => prefix + '_'.repeat(match.length - prefix.length));
  const tree = (mode === 'binding' ? bindingParser : codeParser).parse(source);
  return { tree, offset: region.from };
}
