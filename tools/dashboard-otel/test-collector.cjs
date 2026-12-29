// Send canary secrets through the real collector config and assert none reach the trace exporter.
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');

const image = 'otel/opentelemetry-collector-contrib:0.115.1';
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8' }).trim();
const str = (key, value) => ({ key, value: { stringValue: value } });
const CANARY = 'canary-secret';

const leaky = [
  'db.statement', 'db.query.text', 'db.statement.parameters', 'db.postgresql.values', 'db.connection_string',
  'db.user', 'db.name', 'http.body', 'http.query', 'http.params', 'http.url', 'http.target', 'http.route',
  'http.user_agent', 'http.client_ip', 'http.request.header.cookie', 'http.request.header.authorization',
  'http.error_message', 'url.full', 'url.query', 'exception.message', 'exception.stacktrace', 'user.id',
  'some.future.attribute',
].map((key) => str(key, `${CANARY} ${key}`));

const rawNames = [
  `GET /api/invite/a1b2c3d4-${CANARY}?token=${CANARY}`,
  `GET /api/invite/${CANARY}`,
  `GET /api/${CANARY}/7`,
  `GET /${CANARY}\n/${CANARY}`,
  `GET ?token=${CANARY}`,
];
const span = {
  traceId: '5b8efff798038103d269b633813fc60c',
  spanId: 'eee19b7ec3c1b174',
  traceState: `vendor=${CANARY}`,
  name: 'dashboard.list',
  kind: 2,
  startTimeUnixNano: '1700000000000000000',
  endTimeUnixNano: '1700000001000000000',
  attributes: [...leaky, str('tooljet.dashboard.phase', 'scope'), str('http.method', 'GET')],
  events: [{ timeUnixNano: '1700000000500000000', name: 'exception', attributes: leaky }],
  status: { code: 2, message: CANARY },
};
const payload = {
  resourceSpans: [{
    resource: { attributes: [str('service.name', 'tooljet-local'), str('process.command_args', CANARY)] },
    scopeSpans: [{ scope: { name: 'test' }, spans: [span, ...rawNames.map((name) => ({ ...span, name }))] }],
  }],
};

// Same pipeline, printed instead of sent to Tempo.
const id = docker('run', '-d', '--rm', '-p', '127.0.0.1::4318', '-v', `${__dirname}/collector.yaml:/conf/collector.yaml:ro`,
  image, '--config=/conf/collector.yaml',
  '--config=yaml:exporters::debug::verbosity: detailed',
  '--config=yaml:service::pipelines::traces::exporters: [debug]');
const logs = () => {
  const { stdout, stderr } = spawnSync('docker', ['logs', id], { encoding: 'utf8' });
  return stdout + stderr;
};

(async () => {
  try {
    const url = `http://${docker('port', id, '4318/tcp').split('\n')[0]}/v1/traces`;
    let response;
    for (let i = 0; i < 50 && !response?.ok; i++) {
      await sleep(200);
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).catch(() => undefined);
    }
    assert.ok(response?.ok, `Collector did not accept the span\n${logs()}`);
    let output = '';
    for (let i = 0; i < 50 && !output.includes(`Span #${rawNames.length}`); i++) {
      await sleep(200);
      output = logs();
    }
    assert.ok(output.includes(`Span #${rawNames.length}`), `Spans missing\n${output}`);
    assert.ok(!output.toLowerCase().includes(CANARY), `Secret reached the exporter\n${output}`);
    for (const kept of [': dashboard.list', ': GET /{path}', 'tooljet.dashboard.phase: Str(scope)', 'http.method: Str(GET)', 'service.name: Str(tooljet-local)']) {
      assert.ok(output.includes(kept), `Missing ${kept}\n${output}`);
    }
    console.log(`ok: ${leaky.length} sensitive attributes, span events, status text and raw paths removed`);
  } finally {
    docker('rm', '-f', id);
  }
})();
