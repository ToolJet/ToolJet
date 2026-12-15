#!/bin/bash
set -e

npm cache clean --force

if [ -d "./server/dist" ]; then
  SUFFIX=':prod'
else
  SUFFIX=''
fi

if [ -f "./.env" ]; then
  declare $(grep -v '^#' ./.env | xargs)
fi

# Read the mode with the server's own parser, so the entrypoint and the server never disagree
# (`MIGRATION_MODE = async` or a byte-order mark on line 1 fail the shell loader above, not dotenv).
if [ -f server/dist/src/migration-helpers/migration-mode.js ]; then
  mode=$(cd server && node -e "require('dotenv').config({ path: '../.env' }); process.stdout.write(require('./dist/src/migration-helpers/migration-mode').getMigrationMode())") && export MIGRATION_MODE="$mode"
fi

# MIGRATION_MODE=async: the server runs the data phase in the background with this command, so it holds no plugin steps.
export MIGRATION_SETUP_COMMAND="npm run db:setup$SUFFIX"

if [ -z "$DATABASE_URL" ]; then
  ./server/scripts/wait-for-it.sh $PG_HOST:${PG_PORT:-5432} --strict --timeout=300 -- echo "PostgreSQL is up"
else
  PG_HOST=$(echo "$DATABASE_URL" | awk -F'[/:@?]' '{print $6}')
  PG_PORT=$(echo "$DATABASE_URL" | awk -F'[/:@?]' '{print $7}')

  ./server/scripts/wait-for-it.sh "$PG_HOST:$PG_PORT" --strict --timeout=300 -- echo "PostgreSQL is up"
fi

# Plugin steps write to the database, so its schema comes first. Async mode applies only the schema phase here.
if [ "$MIGRATION_MODE" = "async" ]; then
  MIGRATION_PHASE=schema $MIGRATION_SETUP_COMMAND
else
  $MIGRATION_SETUP_COMMAND
fi
npm run "plugins:install$SUFFIX"
npm run "plugins:uninstall$SUFFIX"
npm run "plugins:reload$SUFFIX"

exec "$@"
