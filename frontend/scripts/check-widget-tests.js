#!/usr/bin/env node
// Widget test gate CLI. Rules and tests: src/test/app-builder/widgetTestGate.js.
//
//   npm run check:widget-tests                         # local: working tree vs merge-base with origin/main
//   npm run check:widget-tests -- --base <ref>         # diff against an explicit commit (CI passes HEAD^1)
//   npm run check:widget-tests -- --allow-no-test-changes   # the `no-tests-needed` PR label
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { checkWidgetTests, isDefinitionPath } = require('../src/test/app-builder/widgetTestGate');
const { importDefinitions } = require('../src/test/app-builder/loadWidgetDefinitions');

const repoRoot = path.resolve(__dirname, '../..');
const EXCLUSIONS = 'frontend/src/test/app-builder/widget-test-exclusions.json';
const DEFINITIONS_SRC = 'packages/widget-definitions/src';

function git(args, options = {}) {
  return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options });
}

function parseArgs(args) {
  const options = { base: undefined, allowNoTestChanges: false };
  for (let index = 0; index < args.length; index++) {
    if (args[index] === '--allow-no-test-changes') options.allowNoTestChanges = true;
    else if (args[index] === '--base' && args[index + 1] && !args[index + 1].startsWith('-')) {
      options.base = args[++index];
    } else throw new Error(`Unknown argument: ${args[index]}`);
  }
  return options;
}

function changedFiles(base) {
  // Rename detection off: the old path counts as removed and the new path as added.
  const entries = git(['diff', '--name-status', '-z', '--no-renames', base]).split('\0');
  const files = [];
  for (let index = 0; index + 1 < entries.length; index += 2) {
    const status = { A: 'added', D: 'removed' }[entries[index]] ?? 'modified';
    files.push({ status, path: entries[index + 1] });
  }
  for (const file of git(['ls-files', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean)) {
    files.push({ status: 'added', path: file });
  }
  return files;
}

// Imports the changed definition files as they are at the base commit and in the working tree,
// each from its own copy of the definitions package, so relative imports between them resolve.
async function loadDefinitions(base, definitionFiles) {
  const loaded = { base: new Map(), head: new Map() };
  if (!definitionFiles.length) return loaded;
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'widget-test-gate-'));
  try {
    const baseRoot = path.join(scratch, 'base');
    fs.mkdirSync(baseRoot);
    if (git(['ls-tree', '--name-only', base, DEFINITIONS_SRC]).trim()) {
      const archive = execFileSync('git', ['archive', base, DEFINITIONS_SRC], { cwd: repoRoot, maxBuffer: 1 << 28 });
      execFileSync('tar', ['-x', '-C', baseRoot], { input: archive });
    }
    const headRoot = path.join(scratch, 'head');
    fs.cpSync(path.join(repoRoot, DEFINITIONS_SRC), path.join(headRoot, DEFINITIONS_SRC), { recursive: true });
    loaded.base = await importDefinitions(baseRoot, definitionFiles);
    loaded.head = await importDefinitions(headRoot, definitionFiles);
    return loaded;
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const base = git([
    'rev-parse',
    '--verify',
    `${options.base ?? git(['merge-base', 'HEAD', 'origin/main']).trim()}^{commit}`,
  ]).trim();
  const files = changedFiles(base);
  const definitions = await loadDefinitions(
    base,
    files.filter(({ path: file }) => isDefinitionPath(file)).map(({ path: file }) => file)
  );
  const { errors, notes } = checkWidgetTests({
    changedFiles: files,
    loadDefinition: (file, side) => definitions[side].get(file) ?? null,
    readTest: (file) => {
      try {
        return fs.readFileSync(path.join(repoRoot, file), 'utf8');
      } catch {
        return null;
      }
    },
    exclusions: JSON.parse(fs.readFileSync(path.join(repoRoot, EXCLUSIONS), 'utf8')),
    allowNoTestChanges: options.allowNoTestChanges,
  });

  console.log(`Widget test gate: ${files.length} changed paths against ${base.slice(0, 10)}.`);
  for (const note of notes) console.log(`Note: ${note}`);
  if (errors.length) {
    console.error(`\nWidget test gate failed (${errors.length}):\n`);
    console.error(errors.map((error) => `- ${error}`).join('\n\n'));
    process.exit(1);
  }
  console.log('Widget test gate passed.');
}

main().catch((error) => {
  console.error(`Widget test gate could not run: ${error.stderr?.toString().trim() || error.message}`);
  console.error('Locally it diffs against origin/main: run `git fetch origin main` first, or pass --base <ref>.');
  process.exit(1);
});
