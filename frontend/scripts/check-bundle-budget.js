/**
 * Fails when the assets that build/index.html loads up front outgrow bundle-budget.json.
 *
 *   npm run build && node scripts/check-bundle-budget.js
 *
 * Measures gzip size (what the network carries) of every <script src> and stylesheet <link> in
 * index.html, plus how many scripts block rendering (no defer/async). The App chunk (RootRouter lazy-loads
 * it right after main, on every authenticated load) is counted too: it is found by the route-path strings in
 * bundle-budget.json `appChunkMarkers`. Other lazy route chunks load on demand and are tracked through
 * route-timing telemetry instead.
 * Lower the numbers in bundle-budget.json when a change shrinks the initial load.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const buildDir = path.join(__dirname, '..', 'build');
const budget = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'bundle-budget.json'), 'utf8'));

const indexPath = path.join(buildDir, 'index.html');
if (!fs.existsSync(indexPath)) {
  console.error('build/index.html not found. Run `npm run build` first.');
  process.exit(2);
}
const html = fs.readFileSync(indexPath, 'utf8');

const gzipKb = (file) => {
  const full = path.join(buildDir, file);
  // A src that is not in build/ is a CDN or deployment-time URL, so it has no local size.
  return fs.existsSync(full) ? zlib.gzipSync(fs.readFileSync(full), { level: 9 }).length / 1024 : 0;
};

const scripts = [...html.matchAll(/<script\b([^>]*)\bsrc="([^"]+)"([^>]*)>/g)].map(([, before, src, after]) => ({
  src,
  blocking: !/\b(defer|async|type="module")/.test(`${before} ${after}`),
}));
const styles = [...html.matchAll(/<link\b[^>]*rel="stylesheet"[^>]*>/g)]
  .map(([tag]) => tag.match(/href="([^"]+)"/)?.[1])
  .filter(Boolean);

// The chunk that holds the routes is the one that contains their path strings.
const appChunks = budget.appChunkMarkers.map((marker) => {
  const found = fs
    .readdirSync(buildDir)
    .filter((f) => /\.js$/.test(f) && fs.readFileSync(path.join(buildDir, f), 'utf8').includes(marker));
  if (found.length !== 1) {
    console.error(`appChunkMarkers "${marker}" matched ${found.length} files; expected 1. Update bundle-budget.json.`);
    process.exit(2);
  }
  return found[0];
});
const jsFiles = [...new Set([...scripts.map((s) => s.src), ...appChunks])];

const rows = [...jsFiles, ...styles].map((file) => ({ file, kb: gzipKb(file) }));
const sum = (files) => files.reduce((total, f) => total + gzipKb(f), 0);

const measured = {
  initialJsGzipKb: sum(jsFiles),
  initialCssGzipKb: sum(styles),
  blockingScripts: scripts.filter((s) => s.blocking).length,
};

console.log('Initial assets (gzip KB):');
rows.sort((a, b) => b.kb - a.kb).forEach(({ file, kb }) => console.log(`  ${kb.toFixed(0).padStart(6)}  ${file}`));
console.log('');

const failures = Object.entries(measured).filter(([key, value]) => value > budget[key]);
Object.entries(measured).forEach(([key, value]) => {
  const over = value > budget[key];
  console.log(`${over ? 'FAIL' : 'ok  '} ${key}: ${value.toFixed(0)} (budget ${budget[key]})`);
});

if (failures.length) {
  console.error(
    '\nInitial load grew past its budget. Lazy-load the new code, or raise bundle-budget.json with a reason.'
  );
  process.exit(1);
}
