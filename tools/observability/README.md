# Local telemetry stack

One container with Grafana, Tempo (traces), Prometheus (metrics), Loki (logs) and an OpenTelemetry collector. For local development only: there is no login, and it only listens on `127.0.0.1`.

What the services send and how to read it: [`.agents/context/telemetry.md`](../../.agents/context/telemetry.md).

## Start

Needs Docker, about 2.7 GB of disk for the image and 1 GB of free memory. The ToolJet server only sends telemetry on the EE and Cloud editions.

```bash
tools/tj/bin/tj obs up --wire   # start the stack and write the server's settings into .env
tools/tj/bin/tj stop            # a running server only reads .env when it starts
tools/tj/bin/tj start
```

Without `--wire`, the command prints the settings with `--json` and leaves `.env` alone.

Grafana: http://localhost:3900, folder **ToolJet**. New data shows up within about a minute.

```bash
tools/tj/bin/tj obs status
tools/tj/bin/tj obs down            # add --purge --yes to delete the stored data too
```

To stop the server sending, set `ENABLE_OTEL=false` in `.env` and restart it.

## AI stack

`ai-stack up --telemetry` (in the tooljet-agent repo) starts this stack, points all the AI services at it and adds the **ToolJet Agent** dashboard.

## Nothing shows up?

1. `tj obs status` says `running`.
2. The server's `.env` has `ENABLE_OTEL=true` and the edition is `ee` or `cloud`.
3. The server was restarted after the change.
4. Something was requested at least twice, more than a minute apart. Rate panels stay empty after a single run.
5. `docker logs tooljet-observability-lgtm-1` shows collector errors.

## Files

| File | What it does |
|---|---|
| `docker-compose.yml` | The container, its ports and version |
| `collector.yaml` | Added to the image's collector. Converts the server's delta metrics, which Prometheus would silently drop, and builds metrics from spans |
| `dashboards.yaml`, `dashboards/` | Grafana dashboards. Edit one in Grafana, then export its JSON over the file |
