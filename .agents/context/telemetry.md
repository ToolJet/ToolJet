# Telemetry

What ToolJet records about itself, how to run it locally and how to use it. Read this before adding a span, metric or log, or when asked why something was slow or failed.

Telemetry is OpenTelemetry (OTLP over HTTP). It is off unless `ENABLE_OTEL=true`, and the server only sends traces and metrics on the EE and Cloud editions. It must never break or slow a request.

## Run it locally

```bash
tools/tj/bin/tj obs up --wire    # Grafana on :3900, OTLP on :4318, settings written to .env
tools/tj/bin/tj stop; tools/tj/bin/tj start
```

Open http://localhost:3900, folder **ToolJet**. Details and troubleshooting: `tools/observability/README.md`. For the whole AI stack, run `./bin/ai-stack up --telemetry` in `ai-stack/` of the tooljet-agent repo (`down` first if it is running), which also adds the **ToolJet Agent** dashboard.

## How it fits together

```
Browser --errors, timings--> Server --AI build--> AI agent --> its tools --> Server API
                                |                    |
                                +------- OTLP -------+--> collector --> traces, metrics, logs --> Grafana
```

An AI build is one trace. The server starts it (`ai.build_turn`), and passes a W3C `traceparent` to the agent. The agent's tool calls come back to the server API in the same trace. Browser events are not joined to traces.

- **Who joins:** on by default on Cloud, off on self-hosted. `OTEL_JOIN_AGENT_TRACES` overrides it. The agent also has to trust the server's address.
- **Outgoing requests:** on Cloud, the server never adds trace headers by itself (`tracePropagator`). To pass a trace to one of our own services, add the header in code. Never send one to an AI provider. Self-hosted servers with telemetry on add them to every outgoing HTTP request, app queries to third-party APIs included.

## What the server sends

| Signal | Examples | Source |
|---|---|---|
| Traces | HTTP requests, controllers, SQL queries, git sync, AI builds | `server/src/otel/tracing.ts`, `instrumentation-config.ts` |
| HTTP, database, Node.js and host metrics | `http.server.duration`, `db.client.operation.duration`, `nodejs.eventloop.*` | OpenTelemetry libraries |
| App metrics | `tooljet.query.*`, `tooljet.app.active_users`, `tooljet.organization.seats`, `tooljet.query_cache.*`, `tooljet.app_validation.issues` | `METRIC` in `server/src/otel/semconv.ts` |
| Workflow metrics | runs refused, limits exceeded, waits | `server/src/modules/workflows/governance-metrics.ts` |
| Browser metrics | `tooljet.frontend.*`, sent through `POST /api/otel/frontend-metrics` | `server/src/modules/frontend-metrics/` |
| Logs | Server logs at `LOG_LEVEL`, browser errors | `server/src/otel/logs.ts` |

In Prometheus, dots become underscores and the unit is added: `tooljet.query.duration` is `tooljet_query_duration_seconds_bucket`.

Not every step becomes a span. Express middleware and quick `BEGIN`/`COMMIT` statements are left out; slow or failed ones are kept.

## Settings

| Server setting | Meaning |
|---|---|
| `ENABLE_OTEL` | Turns telemetry on |
| `ENABLE_OTEL_FRONTEND` | Also collect browser errors and timings |
| `OTEL_EXPORTER_OTLP_TRACES`, `_METRICS`, `_LOGS` | Full URL for each signal. Logs are only sent when theirs is set |
| `OTEL_HEADER` | `Authorization` header for the collector. Traces and metrics only, not logs |
| `SERVICE_NAME` | Defaults to `tooljet` |
| `OTEL_REQUEST_BODY` | What a failed request's trace says about its body: `shape` (default), `off`, or `full` for short debugging. `full` exposes user data and is ignored on Cloud |
| `OTEL_JOIN_AGENT_TRACES` | Pass the trace to the AI agent |

The AI services use the standard names instead: `OTEL_EXPORTER_OTLP_ENDPOINT` (base URL) and `OTEL_SERVICE_NAME`. The server sends delta metrics and the agent cumulative ones, so the collector must convert delta for Prometheus.

## I want to find out...

| Question | Where to look |
|---|---|
| Why did an AI build fail? | **ToolJet Agent** dashboard, "Failed generations". Open the trace and read `tooljet.failure_type` and `tooljet.failure_reason` on `agent.build`, then the red spans. Some red spans are errors the agent recovered from |
| Which tool or model was slow? | The same trace: `execute_tool <name>` and `chat <model>` spans |
| Why was a request slow? | Explore > Tempo: `{ resource.service.name="tooljet" && duration>1s }` |
| Which route is slowest? | **Tooljet Monitoring**, "Route health". 10 s is the highest value it can show |
| Which route fails most? | **Tooljet Monitoring**, "Failing routes" |
| Which app query fails most? | **Tooljet Monitoring**, "Top failing queries" |
| Which problems does app validation find? | **Tooljet Monitoring**, "Validation issues/min by code" |
| What did a failed request contain? | `tooljet.request.body_shape` on its request span: field names, types and sizes |
| Everything about one conversation | Explore > Tempo: `{ span.gen_ai.conversation.id="<id>" }` |
| Logs for a trace | "Related logs" in the trace, or Loki: `{service_name=~".+"} \| trace_id="<id>"` |

To compare performance, run the same traffic before and after the change and compare p95 on the same dashboard panel and time span.

From a script: `http://localhost:3900/api/datasources/proxy/uid/tempo/api/search?q=<TraceQL>`, and the same with `uid/prometheus` and `uid/loki`.

A panel that shows a rate stays empty after a single run: it needs activity in two different minutes.

## Adding telemetry

- **Metric:** name it in `METRIC` (`semconv.ts`). Labels must come from a small fixed set, or from things a workspace has few of. Never use user IDs, raw URLs or error text as labels: each new value is a new time series.
- **Span:** `trace.getTracer('tooljet-<area>').startSpan(...)`, and always end it. IDs belong on spans and logs, not on metrics.
- Create a metric when it is first used. One created before the SDK starts never records.
- A telemetry failure must never reach the caller.
- Production dashboards query these names. Renaming or removing a metric, label or span breaks them.

## Never record

Passwords, tokens, keys, prompts, tool arguments or results, query results, or request bodies beyond what `OTEL_REQUEST_BODY` allows.

What traces do hold: `server/src/otel/sanitize.ts` removes credentials from URLs, parameters and query strings, but other values in them are kept, as are IP addresses, user agents and exception messages. SQL text is recorded without its bound values; a value written into the SQL itself is kept. With `ORM_LOGGING` on, server logs print bound values too.

Tests: `cd server && npm test -- test/modules/otel/unit`. Example metric: `server/src/modules/app-validation/core/telemetry.ts`. `span-privacy.spec.ts` shows how to prove that something is not recorded.
