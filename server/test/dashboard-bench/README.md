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
