// Exercise the provisioned targets with the Prometheus version pinned by compose.yaml.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { panels } = require('./dashboard.json');

const inputs = [];
const checks = [];
const resource = 'tooljet_dashboard_resource';
const mode = 'tooljet_dashboard_mode="root"';
const phase = 'tooljet_dashboard_phase';
const source = 'tooljet_dashboard_source';
const ready = 'tooljet_frontend_dashboard_ready_duration_seconds';
const duration = 'tooljet_dashboard_duration_seconds';
const queries = 'tooljet_dashboard_db_queries';

function series(name, labels, perSecond) {
  for (const kind of ['front-end', 'data-source']) {
    inputs.push({
      series: `${name}{${resource}="${kind}",${mode}${labels ? ',' + labels : ''}}`,
      values: `0+${60 * perSecond * (kind === 'front-end' ? 10 : 1)}x5`,
    });
  }
}

function check(id, unit, value, extra = '', target = 0) {
  const panel = panels.find((p) => p.id === id);
  assert.ok(panel, `Missing panel ${id}`);
  assert.equal(panel.fieldConfig.defaults.unit, unit);
  const { expr } = panel.targets[target];
  const labels = (kind) => `{${resource}="${kind}",${mode}${extra ? ',' + extra : ''}}`;
  const samples = [{ labels: labels('data-source'), value }];
  if (id < 10) samples.push({ labels: labels('front-end'), value: id === 6 ? value * 10 : value });
  checks.push({
    expr,
    eval_time: '5m',
    exp_samples: samples,
  });
}

series(ready + '_count', source + '="cached"', 1);
series(ready + '_count', source + '="waited"', 3);
series(queries + '_sum', '', 16);
series(queries + '_count', '', 2);
series(duration + '_count', phase + '="list"', 2);
series(duration + '_count', phase + '="list",error_type="error"', 1);
check(4, 'short', 8);
check(5, 'percentunit', 0.25);
check(6, 'reqps', 3);
check(6, 'reqps', 1, '', 1);

for (const [id, name, label] of [
  [1, duration, phase + '="list"'],
  [2, ready, source + '="waited"'],
  [3, duration, phase + '="page"'],
  [10, 'tooljet_frontend_dashboard_fetch_duration_seconds', source + '="waited"'],
  [11, 'tooljet_frontend_dashboard_render_duration_seconds', source + '="waited"'],
]) {
  series(name + '_bucket', label + ',le="1"', 1);
  series(name + '_bucket', label + ',le="+Inf"', 1);
  check(id, 's', 0.95, id === 1 ? '' : label, id === 1 ? 1 : 0);
}

// 0.5s per request in total, 0.25s of it inside the list service.
const http = (kind, perSecond) => inputs.push({
  series: `http_server_duration_milliseconds_${kind}{http_method="GET",http_route="/api/v2/data-sources"}`,
  values: `0+${60 * perSecond}x5`,
});
http('sum', 1000);
http('count', 2);
series(duration + '_sum', phase + '="list"', 0.5);
panels.find((p) => p.id === 12).targets.forEach(({ expr }) =>
  checks.push({ expr: `round(${expr}, 0.001)`, eval_time: '5m', exp_samples: [{ labels: '{}', value: 0.25 }] })
);

const tests = [{ interval: '1m', input_series: inputs, promql_expr_test: checks }];
execFileSync('docker', ['run', '--rm', '-i', '--network', 'none', '--entrypoint', '/bin/promtool',
  'prom/prometheus:v2.55.1', 'test', 'rules', '/dev/stdin'], {
  input: JSON.stringify({ tests }),
  stdio: ['pipe', 'inherit', 'inherit'],
});
