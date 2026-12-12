/** @jest-environment node */
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { replaceIdsWithName } from '@/AppBuilder/_stores/utils/replaceIdsWithName';
import type { FieldContext } from '../fieldContext';
import { rootsFor } from '../references';
import { runRules } from '../runRules';
import type { EditorMode, RootKind } from '../types';

type Component = { id: string; name: string; pageId: string; properties: unknown; styles: unknown };
type Query = { id: string; name: string; dataSourceId: string; kind?: string; options: Record<string, unknown> };
type App = {
  components: Component[];
  pages: { id: string; name: string }[];
  dataQueries: Query[];
  dataSources: { id: string; kind: string }[];
};

function* strings(value: unknown, path: string): Generator<{ text: string; path: string }> {
  if (typeof value === 'string') yield { text: value, path };
  else if (typeof value === 'object' && value != null) {
    for (const [key, child] of Object.entries(value)) yield* strings(child, path + '.' + key);
  }
}

function checkApp(app: App, template: string, errors: string[]) {
  const allComponents = new Map(app.components.map((item) => [item.name, item]));
  const componentIds = Object.fromEntries(app.components.map(({ id, name }) => [id, name]));
  const queryIds = Object.fromEntries(app.dataQueries.map(({ id, name }) => [id, name]));
  const queryNames = new Map(app.dataQueries.map(({ id, name }) => [name, id]));
  const sources = new Map(app.dataSources.map(({ id, kind }) => [id, kind]));
  const pages = new Map(app.pages.map(({ id, name }) => [id, name]));
  const rowNames = ['listItem', 'cardData', 'rowData', 'cellValue'];

  function context(mode: EditorMode, lang: string, rootKind: RootKind, pageId?: string): FieldContext {
    const current = pageId ? app.components.filter((item) => item.pageId === pageId) : app.components;
    const names = new Map(current.map(({ name, id }) => [name, id]));
    return {
      mode,
      lang,
      moduleId: 'canvas',
      rootKind,
      rowNames,
      values: {},
      roots: rootsFor({
        kind: rootKind,
        isModule: false,
        rowNames,
        paramNames: [],
        queryHasParameters: false,
        libraryNames: [],
      }),
      surface: pageId ? 'property_field' : mode === 'code' ? 'js_editor' : 'query_field',
      componentIdByName: (name) => names.get(name),
      componentNames: () => [...names.keys()],
      pageOfComponent: (name) => pages.get(allComponents.get(name)?.pageId ?? '') ?? null,
      queryIdByName: (name) => queryNames.get(name),
      queryNames: () => [...queryNames.keys()],
      isKnownId: (namespace, id) => Boolean((namespace === 'components' ? componentIds : queryIds)[id]),
    };
  }

  function check(text: string, path: string, field: FieldContext) {
    const source = replaceIdsWithName(text, { components: componentIds, queries: queryIds });
    for (const diagnostic of runRules(source, field)) {
      if (diagnostic.level === 'error') errors.push(template + ' ' + path + ' ' + diagnostic.message);
    }
  }

  for (const component of app.components) {
    const field = context('binding', 'javascript', 'binding', component.pageId);
    for (const { text, path } of strings(
      { properties: component.properties, styles: component.styles },
      component.name
    )) {
      if (text.includes('{{')) check(text, path, field);
    }
  }

  for (const query of app.dataQueries) {
    const kind = query.kind ?? sources.get(query.dataSourceId);
    const python = kind === 'runpy';
    for (const { text, path } of strings(query.options, query.name)) {
      const isCode = path === query.name + '.code';
      const isTransform =
        path === query.name + '.transformation' &&
        query.options.enableTransformation &&
        query.options.transformationLanguage !== 'python';
      if ((kind === 'runjs' && isCode) || isTransform) check(text, path, context('code', 'javascript', 'runjs'));
      else if (text.includes('{{') && !(python && isCode)) {
        const bindingLanguage = kind === 'postgresql' || path.includes('sqlQuery') ? 'sql' : 'javascript';
        check(text, path, context('binding', bindingLanguage, 'queryField'));
      }
    }
  }
}

test('does not report errors in the shipped template and sample apps', () => {
  const templates = resolve(__dirname, '../../../../../../server/templates');
  const errors: string[] = [];
  let count = 0;
  const paths = readdirSync(templates, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return [entry.name + '/definition.json'];
    if (['sample_app_def.json', 'onboard_sample_app.json'].includes(entry.name)) return [entry.name];
    return [];
  });
  for (const file of paths) {
    let contents;
    try {
      contents = readFileSync(resolve(templates, file), 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    const { app }: { app: { definition: { appV2: App } }[] } = JSON.parse(contents);
    for (const item of app) {
      checkApp(item.definition.appV2, file, errors);
      count++;
    }
  }
  expect(count).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
