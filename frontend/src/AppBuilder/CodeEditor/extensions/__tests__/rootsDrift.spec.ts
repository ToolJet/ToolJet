/** @jest-environment node */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { rootsFor } from '../references';

test('includes the static runtime namespaces and RunJS arguments', () => {
  const builder = resolve(__dirname, '../../..');
  const extractKeys = (filename: string, block: RegExp, key: RegExp) => {
    const match = readFileSync(resolve(builder, filename), 'utf8').match(block);
    expect(match).not.toBeNull();
    return Array.from((match?.[1] ?? '').matchAll(key), (part) => part[1]);
  };
  const ast = extractKeys('_stores/ast.js', /const validRootObjects = \{([^}]+)\}/, /^\s*(\w+): true/gm);
  const runtime = extractKeys(
    'CodeEditor/utils.js',
    /\[\s*('variables',[\s\S]+?)\.\.\.Object\.keys\(customObjects\)/,
    /'(\w+)'/g
  );
  const runJs = extractKeys('_stores/slices/queryPanelSlice.js', /const fnParams = \[([\s\S]*?)\];/, /^\s*'(\w+)',/gm);
  const base = { isModule: true, rowNames: [], paramNames: [], libraryNames: [], queryHasParameters: true };
  const binding = rootsFor({ ...base, kind: 'binding' });
  expect([...binding]).toEqual(expect.arrayContaining(ast));
  expect(binding).toEqual(new Set(runtime));
  expect([...rootsFor({ ...base, kind: 'runjs' })]).toEqual(expect.arrayContaining(runJs));
});
