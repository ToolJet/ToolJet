#!/usr/bin/env bash
# Detects changed server modules and runs their Jest tests (unit + e2e).
# Usage: scripts/test-changed.sh
#
# Fallback: cross-cutting changes (helpers/entities/dto/lib, jest config/setup) → run
# all tests. Tooling-only changes (scripts, package.json) don't affect test selection
# and are ignored. Anything else unrecognized under server/ also falls back to all, as
# a safety net.
# NODE_ENV=test is set by the npm scripts themselves (server/package.json,
# run-e2e.sh) — no env needed from the caller.

set -euo pipefail

ROOT=$(git rev-parse --show-toplevel)
SERVER_DIR="$ROOT/server"

# Resolve merge base against the PR base branch (or main as local fallback).
BASE_BRANCH="${BASE_BRANCH:-main}"
if ! MERGE_BASE=$(git merge-base HEAD "origin/${BASE_BRANCH}" 2>/dev/null); then
  echo "warn: could not resolve merge base with origin/${BASE_BRANCH} — running all server unit tests"
  RUN_ALL=true
  SERVER_FILES=""
else
  ALL_CHANGED=$(git diff --name-only "$MERGE_BASE" HEAD)
  # docs-only edits (*.md) don't need tests — mirrors detect-changes in ci.yml
  SERVER_FILES=$(echo "$ALL_CHANGED" | grep "^server/" | grep -v '\.md$' || true)
fi

RUN_ALL="${RUN_ALL:-false}"

if [[ -z "${SERVER_FILES:-}" && "$RUN_ALL" != "true" ]]; then
  echo "No server files changed — skipping."
  exit 0
fi

MODULES=()

while IFS= read -r file; do
  [[ -z "$file" ]] && continue
  case "$file" in
    server/src/modules/*)
      mod=$(echo "$file" | sed 's|server/src/modules/\([^/]*\)/.*|\1|')
      MODULES+=("$mod")
      ;;
    server/test/modules/*)
      mod=$(echo "$file" | sed 's|server/test/modules/\([^/]*\)/.*|\1|')
      MODULES+=("$mod")
      ;;
    server/ee)
      echo "Submodule pointer change (ignored; the ee-server PR runs its own tests): $file"
      ;;
    server/ee/*)
      mod=$(echo "$file" | sed 's|server/ee/\([^/]*\)/.*|\1|')
      MODULES+=("$mod")
      ;;
    server/src/helpers/*|server/src/entities/*|server/src/dto/*|server/lib/*)
      echo "Cross-cutting change in: $file"
      RUN_ALL=true
      ;;
    server/test/jest-*.config.ts|server/test/jest-*setup*.ts)
      echo "Test infra change in: $file"
      RUN_ALL=true
      ;;
    server/scripts/*|server/package.json|server/package-lock.json)
      echo "Non-test-selecting change (ignored): $file"
      ;;
    *)
      echo "Unrecognized server change, falling back to all: $file"
      RUN_ALL=true
      ;;
  esac
done <<< "${SERVER_FILES:-}"

UNIQUE_MODULES=()
if [[ ${#MODULES[@]} -gt 0 ]]; then
  while IFS= read -r line; do
    UNIQUE_MODULES+=("$line")
  done < <(printf '%s\n' "${MODULES[@]}" | sort -u)
fi

if [[ "$RUN_ALL" == "true" ]]; then
  PATTERN=""
  echo "Running all server tests"
elif [[ ${#UNIQUE_MODULES[@]} -eq 0 ]]; then
  echo "No test-affecting server changes — skipping."
  exit 0
else
  MODULE_REGEX=$(IFS='|'; echo "${UNIQUE_MODULES[*]}")
  PATTERN="test/modules/(${MODULE_REGEX})/"
  echo "Changed modules: ${UNIQUE_MODULES[*]}"
fi

# A local hook must not run the whole server suite: it saturates the machine for a change that touched
# a few modules. This happens when the diff is taken against the wrong base (a release-line branch
# compared with main) or when a cross-cutting file changed. CI keeps the full run.
if [[ "$RUN_ALL" == "true" && "${CI:-}" != "true" && "${TJ_ALLOW_FULL_RUN:-}" != "1" ]]; then
  echo "Refusing to run the whole server suite locally (diff base: origin/${BASE_BRANCH})."
  echo "Set BASE_BRANCH=<the PR's base branch> so only changed modules run, set TJ_ALLOW_FULL_RUN=1 to run"
  echo "everything, or push with --no-verify and let CI run the suite."
  exit 1
fi

cd "$SERVER_DIR"

unit_args=()
e2e_args=(--ci)
if [[ -n "$PATTERN" ]]; then
  unit_args+=(--testPathPatterns="$PATTERN")
  e2e_args+=(--testPathPatterns "$PATTERN")
fi
if [[ "${CI:-}" == "true" ]]; then
  unit_args+=(--json --outputFile /tmp/tj-unit-results.json)
  mkdir -p /tmp/tj-e2e-json
  e2e_args+=(--json-output-dir /tmp/tj-e2e-json)
fi

# ${arr[@]+...} guard: empty-array expansion breaks under set -u on bash 3.2 (macOS)
echo "--- Lint ---"
npm run lint

echo "--- Typecheck ---"
npx tsc --noEmit -p tsconfig.build.json

echo "--- Unit tests ---"
npm run test -- ${unit_args[@]+"${unit_args[@]}"}

# e2e is CI-only: slow, flake-prone locally, and CI re-runs it regardless.
if [[ "${CI:-}" == "true" ]]; then
  echo "--- E2e tests ---"
  npm run test:e2e -- ${e2e_args[@]+"${e2e_args[@]}"}
else
  echo "--- E2e tests: skipped locally (CI runs them) ---"
fi
