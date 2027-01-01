# Apps and Modules HTTP control

Run from the repository root on a local development machine. Use a migrated, empty pair of test databases with no other connections. The names must be unquoted and end in `_test` in `.env.test`. Both must be on 127.0.0.1 port 5432. The local PostgreSQL CLI user needs permission to clone them. Use the usual server test dependencies and Redis.

```sh
nvm use
server/test/dashboard-bench/run.sh ce
BENCH_TYPE=module BENCH_CLIENTS=1,4 server/test/dashboard-bench/run.sh ee
BENCH_SIZES=1000,10000 BENCH_CLIENTS=1 BENCH_GROWTH=1 BENCH_PLANS=1 \
  server/test/dashboard-bench/run.sh ce > /tmp/apps-growth.log 2>&1
```

The wrapper creates two disposable databases and removes only those copies when it exits. The dedicated Jest configuration skips global database resets and retries. Both live database names are checked before fixture writes. Never point this at a production database. If interrupted by SIGKILL, check for leftover clones named `tj_bench_<16 hex digits>_test` and the matching `_tjdb` copy.

The benchmark uses real Nest HTTP requests, independent logins and the actual connection pool outside the normal Jest transaction proxy. It runs a serial control for each user, then two warmup batches and measured batches. The first session owns the resources. Each group of four contains two admins, one builder and one end user. The fixture has three versions per resource, no released current version and a folder with 30 members. End users should see empty lists and a 404 on folder access. The server may log these expected denials. Every successful response must equal that session's serial result.

- `BENCH_TYPE` accepts `front-end` (default) or `module`.
- `BENCH_CLIENTS` defaults to `1,4,16`. Each batch waits for its slowest request. Compare matching client counts and role mixes across revisions.
- `BENCH_ROUNDS` defaults to 10. Use at least 100 observations per case before interpreting p95. The test fails on the first unexpected HTTP result or timeout. Its total budget is 15 minutes. Split large runs by client count.
- `BENCH_SIZES` defaults to 100. Choose an increasing subset of 100, 1000 and 10000. At 1000 and above the synthetic insert disables user triggers on the cloned app_versions table inside a transaction, then re-enables them before measurement. Foreign keys stay active. Fixture insertion has a 60 second statement limit and HTTP requests have a 15 second timeout.
- `BENCH_GROWTH=1` runs each size before and after manual ANALYZE. Autovacuum can refresh statistics independently. Inspect estimated and actual rows with `BENCH_PLANS=1` to confirm planner behavior. Plans use a separate read-only EXPLAIN ANALYZE outside timed batches. Keep raw logs local because plans contain fixture identifiers.

Filter the log for lines starting with `DASHBOARD `. Timings are milliseconds. SQL calls include guards and session work. Peak checked-out connections show overlap and can exceed client count because one request can issue parallel reads. Throughput includes client-side validation. Response bytes are uncompressed. The mixed-client folder metric includes expected denials. This is an in-process regression control with Jest overhead. It cannot establish production capacity or browser rendering speed.

## Data Sources

`BENCH_FILE=data-sources-bulk` measures bulk delete, move, remove and folder delete, one request at a time. `BENCH_SIZES`, `BENCH_NOISE` and `BENCH_DROP_INDEX` work as for `data-sources`; `BENCH_ITEMS` (default `1,10,50`) is the selection size, `BENCH_SAMPLES` (default 20) the timed requests per case, `BENCH_QUERIES` defaults to 10. Git sync is not configured in the fixture, so its checks return early.

`BENCH_FILE=data-sources server/test/dashboard-bench/run.sh ee` measures `GET /api/v2/data-sources` (root, search, folder) with the same clone and load loop. `BENCH_SIZES` and `BENCH_CLIENTS` as above; `BENCH_SAMPLES` (default 100) is the observations per case. `BENCH_NOISE` adds that many sources in another workspace, `BENCH_QUERIES` adds that many data queries per source, `BENCH_PLANS=1` prints the plans. `BENCH_DROP_INDEX=idx_name` drops that index in the clone, for a without-index run.

### Data Sources telemetry baseline

From the repository root, use the local test setup above and a clean shell with other `BENCH_*` and telemetry settings unset. Run the two commands sequentially. Each creates a separate pair of disposable clones.

```sh
nvm use
export BENCH_FILE=data-sources BENCH_CLIENTS=1 BENCH_SIZES=100,1000 BENCH_SAMPLES=100
BENCH_OTEL=off server/test/dashboard-bench/run.sh ce
BENCH_OTEL=on server/test/dashboard-bench/run.sh ce
```

Explicit `off` and `on` select three comparable page-one cases at page size 50 and require at least 100 timed observations each. Leave `BENCH_OTEL` unset for the original matrix. Root excludes the 30 folder members and includes the folder. Broad search matches all seeded names. Folder lists those 30 members. One admin owns the sources and has one activity row per source. There is no additional workspace noise, query fan-out, dropped index or plan capture.

The enabled run initializes dashboard histograms and a local Node tracer with no external exporters. Jest bypasses automatic module hooks, so the harness calls the same query counter at the pg client boundary. Outside the timer it checks one list observation per call, including both warmup batches, and a positive SQL count for each mode. This measures local dashboard instrumentation including the query hook. It excludes automatic tracing of other libraries, OTLP transport, collection infrastructure and browser rendering. See the [Grafana queries](../../../tools/dashboard-otel/README.md) for those separate browser and service measurements.

#### Local results, 2026-12-28

CE on Apple M2 (8 CPUs), macOS 27.3, Node 22.23.4, PostgreSQL 16.12, pool limit 25. One client, 100 timed requests per cell after a serial control and two warmups. Each p95 is the 95th ordered observation. Values are **off / on**, regardless of run order. Observed p95 change is `100 × (on / off − 1)`. SQL per HTTP request includes session and guard work and was identical across settings.

First pair, off then on. One-minute host load at start, switch and finish was 20.20, 15.97 and 12.66.

| Sources | Mode | p50 ms | p95 ms | p95 change | Requests/s | SQL/request |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 100 | root | 91.88 / 43.05 | 263.69 / 76.20 | -71.1% | 8 / 19.2 | 26 |
| 100 | search-broad | 63.18 / 48.87 | 196.64 / 136.29 | -30.7% | 10.6 / 15.3 | 27 |
| 100 | folder | 48.73 / 29.01 | 151.07 / 66.45 | -56.0% | 13.6 / 25.2 | 27 |
| 1000 | root | 53.55 / 37.47 | 151.09 / 67.19 | -55.5% | 14 / 22.1 | 26 |
| 1000 | search-broad | 52.58 / 41.73 | 137.52 / 81.81 | -40.5% | 13.6 / 19.1 | 27 |
| 1000 | folder | 26.95 / 23.88 | 53.36 / 48.32 | -9.4% | 29.9 / 32.4 | 27 |

Second pair, repeat the same two commands in reverse order (on then off). One-minute load was 9.60, 25.15 and 17.65.

| Sources | Mode | p50 ms | p95 ms | p95 change | Requests/s | SQL/request |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 100 | root | 66.70 / 83.83 | 182.81 / 276.35 | +51.2% | 11.2 / 8.4 | 26 |
| 100 | search-broad | 56.61 / 66.67 | 168.09 / 260.12 | +54.8% | 11.9 / 9.3 | 27 |
| 100 | folder | 44.77 / 41.13 | 106.01 / 98.21 | -7.4% | 16.2 / 18 | 27 |
| 1000 | root | 50.90 / 53.76 | 168.28 / 131.11 | -22.1% | 13.3 / 14 | 26 |
| 1000 | search-broad | 57.24 / 56.99 | 149.89 / 167.57 | +11.8% | 12.8 / 11.4 | 27 |
| 1000 | folder | 32.81 / 39.28 | 91.67 / 126.78 | +38.3% | 21.1 / 15.5 | 27 |

**Overhead is inconclusive on this host.** Four of six p95 differences changed sign when run order reversed. Other workloads were active and host load varied substantially. Each p95 has only five observations above it. Use the results as a local reproduction baseline and repeat on a quiet machine with alternating run order before setting a regression threshold.

## Bulk app delete

`BENCH_FILE=apps-bulk server/test/dashboard-bench/run.sh ee` measures `POST /api/v2/apps/bulk-delete`, one request at a time. `BENCH_ITEMS` (default `1,10,50`) is the selection size and `BENCH_SAMPLES` (default 100) the timed requests per case. Git sync is not configured in the fixture, so the branch-scoped delete and its push are not covered.

## Authenticated requests (CE)

```sh
BENCH_FILE=auth BENCH_CLIENTS=1,4 BENCH_SAMPLES=100 server/test/dashboard-bench/run.sh ce
```

Compare the same command before and after a change. Each client signs in as a different admin in one workspace. The benchmark reads the workspace list and a 50-item page of 100 data sources, both with the default branch inferred and with its ID supplied explicitly. Each combination gets at least `BENCH_SAMPLES` observations, rounded up to a whole batch. The workspace list includes handler work, so its timings cover more than JWT validation. SQL totals include transaction statements and session updates.


## Granular app and module permissions (CE)

```sh
BENCH_FILE=grants BENCH_GRANTS=1000 BENCH_SAMPLES=100 server/test/dashboard-bench/run.sh ce
```

Each resource type gets a separate workspace. One builder starts with no visible apps of that type and receives one group grant covering 1,000 of 1,001 resources. The fixture replaces the default workspace-wide grant in the disposable clone. It checks the stored links, total, actions and first page, then compares each response to the serial control. Permission row counts come from replaying the membership SELECT outside timed requests. SQL totals include the whole HTTP request. The grant count is the number of linked apps, not the number of groups.

Use `BENCH_TYPE=front-end` or `BENCH_TYPE=module` to run one case. `BENCH_TYPE=workflow` checks the CE empty result when workflow permissions are unavailable and skips timings. It requires the workflow visibility fix.

