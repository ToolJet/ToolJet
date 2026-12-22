/**
 * Static checks behind the ToolJet Database branch guard specs. Each takes the tree to read (`src` for CE,
 * `ee` for the private one), so both editions run the same rules over their own code.
 */
import * as fs from 'fs';
import * as path from 'path';
import { TJDB_BRANCH_SCOPE } from '@modules/tooljet-db/interceptors/tjdb-branch.interceptor';

const SERVER_ROOT = path.resolve(__dirname, '../..');

function sourceFiles(root: string): string[] {
  return fs.readdirSync(path.join(SERVER_ROOT, root), { withFileTypes: true }).flatMap((entry) => {
    const file = `${root}/${entry.name}`;
    if (entry.isDirectory()) return ['test', 'node_modules'].includes(entry.name) ? [] : sourceFiles(file);
    return file.endsWith('.ts') ? [file] : [];
  });
}

const read = (file: string) => fs.readFileSync(path.join(SERVER_ROOT, file), 'utf8');

const REACHES_TOOLJET_DB =
  /TooljetDb\w*Service|ImportExportResourcesService|TemplatesService|ExternalApisService|findTooljetDbTables/;

/**
 * Controllers that can reach ToolJet Database but whose routes don't all run in a branch scope, as
 * `file#Class`. `methodLevel` names the handlers that must be scoped; everything else needs the scope on the class.
 */
export function unscopedTjdbControllers(
  root: string,
  exceptions: { methodLevel: Record<string, string[]>; noTjdbRoutes: Record<string, string> }
): string[] {
  const controllers = sourceFiles(root).filter(
    (file) =>
      /controller(\.v\d+)?\.ts$/.test(file) && (REACHES_TOOLJET_DB.test(read(file)) || file in exceptions.methodLevel)
  );

  return controllers.flatMap((file) => {
    if (file in exceptions.noTjdbRoutes) return [];
    const exported: Record<string, unknown> = jest.requireActual(path.join(SERVER_ROOT, file));
    return Object.entries(exported)
      .filter(([, cls]) => typeof cls === 'function' && Reflect.getMetadata('path', cls) !== undefined)
      .filter(([, cls]) => {
        const handlers = exceptions.methodLevel[file];
        if (!handlers) return !Reflect.getMetadata(TJDB_BRANCH_SCOPE, cls as object);
        const prototype = (cls as { prototype: Record<string, object> }).prototype;
        return handlers.some((name) => !Reflect.getMetadata(TJDB_BRANCH_SCOPE, prototype[name]));
      })
      .map(([name]) => `${file}#${name}`);
  });
}

// A table's name differs per branch, and these read it straight from the registry or SQL, past the resolver.
const NAME_LOOKUPS = [/where:\s*\[?\s*\{[^{}]*\btableName\b/g, /\btableName:\s*In\(/g, /\bit\.table_name\b/g];

/** Name-based InternalTable lookups per file, to compare against an allowlist. */
export function tableNameLookups(root: string): Record<string, number> {
  const found: Record<string, number> = {};
  for (const file of sourceFiles(root)) {
    const source = read(file);
    if (!/InternalTable|internal_tables/.test(source)) continue;
    const count = NAME_LOOKUPS.reduce((total, pattern) => total + (source.match(pattern)?.length ?? 0), 0);
    if (count) found[file] = count;
  }
  return found;
}
