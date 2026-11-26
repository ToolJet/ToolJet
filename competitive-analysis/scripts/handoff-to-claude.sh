#!/usr/bin/env bash
set -euo pipefail

# From Codex, run this entire script with one-time approval outside the command
# sandbox. Both Claude commands need the signed-in macOS login context, and the
# first must be able to save the session under ~/.claude/projects.
if [[ $# -eq 1 && ( $1 == --help || $1 == -h ) ]]; then
  printf 'Usage: %s WORKSPACE PROMPT_FILE\n       %s WORKSPACE - < prompt.txt\n' "$0" "$0"
  printf '\nFrom Codex, run the whole script with one-time approval outside the command sandbox.\n'
  exit 0
fi
if [[ $# -ne 2 ]]; then
  printf 'Usage: %s WORKSPACE PROMPT_FILE (use - for stdin)\n' "$0" >&2
  exit 2
fi

if [[ $2 == - ]]; then
  prompt=$(cat)
else
  prompt=$(cat -- "$2")
fi
if [[ ! $prompt =~ [^[:space:]] ]]; then
  printf 'The handoff prompt is empty.\n' >&2
  exit 2
fi

cd -- "$1"
session_id=$(uuidgen | tr '[:upper:]' '[:lower:]')
printf 'Claude session ID %s\n' "$session_id"
seed_prompt=$(printf '%s\n\n%s' \
  'Save the handoff below as context for this session. Reply HANDOFF_READY and wait for my next message in Desktop. Do not read workspace files, run tools, or begin the task yet.' \
  "$prompt")
claude -p --session-id "$session_id" -- "$seed_prompt"
claude --desktop --resume "$session_id"
