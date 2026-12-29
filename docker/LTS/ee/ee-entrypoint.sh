#!/bin/bash
set -e

npm cache clean --force

# ================== refresh AWS RDS cert bundle (best-effort, falls back to baked-in) ==================
# Download only. NODE_EXTRA_CA_CERTS is left to the user so a custom CA is never overridden.
# AWS RDS over SSL: set NODE_EXTRA_CA_CERTS=/home/appuser/certs/global-bundle.pem
# (or a PEM that combines this bundle with your own CA).
mkdir -p /home/appuser/certs
if wget -O /home/appuser/certs/global-bundle.pem.tmp https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem; then
  mv /home/appuser/certs/global-bundle.pem.tmp /home/appuser/certs/global-bundle.pem
  echo "RDS cert bundle refreshed successfully."
else
  rm -f /home/appuser/certs/global-bundle.pem.tmp
  echo "Warning: Failed to refresh RDS cert bundle (no internet access or unreachable). Using bundle baked into image at build time."
fi

# Load environment variables from .env if the file exists
if [ -f "./.env" ]; then
  export $(grep -v '^#' ./.env | xargs -d '\n') || true
fi

# Start Redis server only if REDIS_HOST is localhost or not set
if [ -z "$REDIS_HOST" ] || [ "$REDIS_HOST" = "localhost" ]; then
  # Bundled Redis is loopback-only; a random per-boot password stops data sources pointed at localhost from reaching it
  export REDIS_PASSWORD="${REDIS_PASSWORD:-$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')}"
  REDIS_AUTH_CONF=$(mktemp)
  chmod 600 "$REDIS_AUTH_CONF"
  printf 'include %s\nrequirepass %s\n' "/etc/redis/redis.conf" "$REDIS_PASSWORD" > "$REDIS_AUTH_CONF"
  echo "Starting Redis server locally..."
  # Own session: tini -g signals the server's process group, these stop only with the container.
  setsid redis-server "$REDIS_AUTH_CONF" &
elif [ -n "$REDIS_URL" ]; then
  echo "REDIS_URL connection is set: $REDIS_URL"
else
  echo "Using external Redis at $REDIS_HOST:$REDIS_PORT."

  # Validate external Redis connection
  if ! ./server/scripts/wait-for-it.sh "$REDIS_HOST:${REDIS_PORT:-6379}" --strict --timeout=300 -- echo "Redis is up"; then
    echo "Error: Unable to connect to Redis at $REDIS_HOST:$REDIS_PORT."
    exit 1
  fi
fi

# Check if PGRST_HOST starts with "localhost"
if [[ "$PGRST_HOST" == localhost:* ]]; then
  echo "Starting PostgREST server locally..."

  # Generate PostgREST configuration in a writable directory
  POSTGREST_CONFIG_PATH="/tmp/postgrest.conf"

  echo "db-uri = \"${PGRST_DB_URI}\"" > "$POSTGREST_CONFIG_PATH"
  echo "db-pre-config = \"postgrest.pre_config\"" >> "$POSTGREST_CONFIG_PATH"
  echo "server-port = \"${PGRST_SERVER_PORT}\"" >> "$POSTGREST_CONFIG_PATH"

  # Starting PostgREST
  echo "Starting PostgREST..."
  setsid postgrest "$POSTGREST_CONFIG_PATH" &
else
  echo "Using external PostgREST at $PGRST_HOST."
fi

# Determine setup command based on the presence of ./server/dist
if [ -d "./server/dist" ]; then
  SETUP_CMD='npm run db:setup:prod'
else
  SETUP_CMD='npm run db:setup'
fi

# Read the mode with the server's own parser, so the entrypoint and the server never disagree
# (`MIGRATION_MODE = async` or a byte-order mark on line 1 fail the shell loader above, not dotenv).
if [ -f server/dist/src/migration-helpers/migration-mode.js ]; then
  mode=$(cd server && node -e "require('dotenv').config({ path: '../.env' }); process.stdout.write(require('./dist/src/migration-helpers/migration-mode').getMigrationMode())") && export MIGRATION_MODE="$mode"
fi

# MIGRATION_MODE=async: the server runs migrations itself, in the background.
export MIGRATION_SETUP_COMMAND="$SETUP_CMD"
if [ "$MIGRATION_MODE" = "async" ]; then
  SETUP_CMD=true
fi

# Wait for PostgreSQL connection
if [ -z "$DATABASE_URL" ]; then
  ./server/scripts/wait-for-it.sh $PG_HOST:${PG_PORT:-5432} --strict --timeout=300 -- echo "PostgreSQL is up"
else
  PG_HOST=$(echo "$DATABASE_URL" | awk -F'[/:@?]' '{print $6}')
  PG_PORT=$(echo "$DATABASE_URL" | awk -F'[/:@?]' '{print $7}')

  ./server/scripts/wait-for-it.sh "$PG_HOST:$PG_PORT" --strict --timeout=300 -- echo "PostgreSQL is up"
fi

# Run setup command if defined
if [ -n "$SETUP_CMD" ]; then
  $SETUP_CMD
fi

exec "$@"