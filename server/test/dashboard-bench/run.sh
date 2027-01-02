#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${1:-}" in ce|ee) export TOOLJET_EDITION="$1";; *) echo "Usage: $0 ce|ee" >&2; exit 2;; esac
export PGHOST=127.0.0.1 PGPORT=5432 NODE_ENV=test
unset DATABASE_URL TOOLJET_DB_URL
export DASHBOARD_BENCH_DB="tj_bench_$(openssl rand -hex 8)_test"
main=$(sed -n 's/^PG_DB=//p' ../.env.test)
secondary=$(sed -n 's/^TOOLJET_DB=//p' ../.env.test)
[[ "$main" =~ ^[a-zA-Z0-9_]+_test$ && "$secondary" =~ ^[a-zA-Z0-9_]+_test$ ]] || exit 2
createdb -T "$main" "$DASHBOARD_BENCH_DB"
trap 'dropdb "$DASHBOARD_BENCH_DB"' EXIT
createdb -T "$secondary" "${DASHBOARD_BENCH_DB}_tjdb"
trap 'dropdb "${DASHBOARD_BENCH_DB}_tjdb"; dropdb "$DASHBOARD_BENCH_DB"' EXIT
node_modules/.bin/jest --config test/dashboard-bench/jest.config.ts --selectProjects "$1" --runInBand --forceExit --testPathPatterns "/${BENCH_FILE:-apps}\.bench"
