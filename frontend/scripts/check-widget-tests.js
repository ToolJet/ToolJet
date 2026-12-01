#!/usr/bin/env node
// Widget test gate CLI. Rules and tests: src/test/app-builder/widgetTestGate.js.
//
//   npm run check:widget-tests                         # local: working tree vs merge-base with origin/main
//   npm run check:widget-tests -- --base <ref>         # diff against an explicit commit (CI passes HEAD^1)
//   npm run check:widget-tests -- --allow-no-test-changes   # the `no-tests-needed` PR label
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { checkWidgetTests } = require('../src/test/app-builder/widgetTestGate');

const repoRoot = path.resolve(__dirname, '../..');
const EXCLUSIONS = 'frontend/src/test/app-builder/widget-test-exclusions.json';

function git(args) {
  return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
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

try {
  const options = parseArgs(process.argv.slice(2));
  const base = git([
    'rev-parse',
    '--verify',
    `${options.base ?? git(['merge-base', 'HEAD', 'origin/main']).trim()}^{commit}`,
  ]).trim();
  const files = changedFiles(base);
  const { errors, notes } = checkWidgetTests({
    changedFiles: files,
    readBase: (file) => {
      try {
        return git(['show', `${base}:${file}`]);
      } catch {
        return null;
      }
    },
    readHead: (file) => {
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
} catch (error) {
  console.error(`Widget test gate could not run: ${error.stderr?.toString().trim() || error.message}`);
  console.error('Locally it diffs against origin/main: run `git fetch origin main` first, or pass --base <ref>.');
  process.exit(1);
}
