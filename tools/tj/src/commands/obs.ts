// obs: the local telemetry stack in tools/observability (Grafana :3900, OTLP :4318).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Command } from '../args.ts';
import { writeEnv } from '../env.ts';
import { repoAt } from '../repo.ts';
import { capture, run } from '../sh.ts';
import { logFile } from '../state.ts';
import { emit, EXIT, since, TjError, ui } from '../ui.ts';

const GRAFANA = 'http://localhost:3900';
const OTLP = 'http://localhost:4318';

// The server's own names; the other AI services read the standard OTEL_EXPORTER_OTLP_ENDPOINT.
export function otelEnv(): Record<string, string> {
  return {
    ENABLE_OTEL: 'true',
    ENABLE_OTEL_FRONTEND: 'true',
    OTEL_EXPORTER_OTLP_TRACES: `${OTLP}/v1/traces`,
    OTEL_EXPORTER_OTLP_METRICS: `${OTLP}/v1/metrics`,
    OTEL_EXPORTER_OTLP_LOGS: `${OTLP}/v1/logs`,
    OTEL_JOIN_AGENT_TRACES: 'true',
  };
}

async function compose(cwd: string, label: string, args: string[]) {
  const { root } = await repoAt(cwd);
  const file = join(root, 'tools/observability/docker-compose.yml');
  if ((await capture('docker', ['info'], { cwd: root })).code !== 0) {
    throw new TjError('docker is not running', { hint: 'start Docker Desktop (or colima), then retry' });
  }
  await run(label, 'docker', ['compose', '-f', file, ...args], { cwd: root, log: logFile(root, 'obs') });
}

export const obsUp: Command = {
  name: 'obs up',
  summary: 'Start the local telemetry stack (Grafana :3900, OTLP :4318)',
  usage: 'tj obs up [--wire]',
  options: { wire: { type: 'boolean', desc: 'Also write the telemetry settings into .env' } },
  async run({ values, cwd }) {
    const t = Date.now();
    ui.step('starting telemetry stack (first run downloads about 2.7 GB)');
    const envFile = join((await repoAt(cwd)).root, '.env');
    if (values.wire && !existsSync(envFile)) throw new TjError(`no ${envFile}`, { hint: 'tj setup --app' });
    await compose(cwd, 'obs up', ['up', '-d', '--wait', '--wait-timeout', '180']);
    if (values.wire) writeEnv(envFile, readFileSync(envFile, 'utf8'), otelEnv());
    ui.ok(`telemetry stack up ${since(t)}: ${GRAFANA}`);
    emit({ grafana: GRAFANA, otlp: OTLP, wired: Boolean(values.wire), env: otelEnv() });
  },
};

export const obsDown: Command = {
  name: 'obs down',
  summary: 'Stop the local telemetry stack',
  usage: 'tj obs down [--purge --yes]',
  options: {
    purge: { type: 'boolean', desc: 'Also delete stored traces, metrics and logs' },
    yes: { type: 'boolean', desc: 'Confirm --purge' },
  },
  async run({ values, cwd }) {
    if (values.purge && !values.yes) {
      throw new TjError('would delete the stored traces, metrics and logs', { code: EXIT.usage, hint: 're-run with --yes' });
    }
    await compose(cwd, 'obs down', ['down', ...(values.purge ? ['-v'] : [])]);
    ui.ok('telemetry stack stopped');
    emit({ purged: Boolean(values.purge) });
  },
};

export const obsStatus: Command = {
  name: 'obs status',
  summary: 'Show whether the local telemetry stack is running',
  usage: 'tj obs status',
  async run({ cwd }) {
    const { root } = await repoAt(cwd);
    const file = join(root, 'tools/observability/docker-compose.yml');
    const r = await capture('docker', ['compose', '-f', file, 'ps', '--format', 'json'], { cwd: root });
    if (r.code !== 0) throw new TjError(`docker compose ps failed: ${r.err}`, { hint: 'is Docker running?' });
    const services = r.out ? r.out.split('\n').map((l) => JSON.parse(l) as { Service: string; State: string }) : [];
    emit({ grafana: GRAFANA, services: services.map((s) => ({ service: s.Service, state: s.State })) }, () => {
      for (const s of services) process.stdout.write(`${s.Service.padEnd(16)} ${s.State}\n`);
      if (!services.length) process.stdout.write('not running (tj obs up)\n');
    });
  },
};
