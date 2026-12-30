# tooljet-mcp, for the self-hosted MCP-over-socket relay (ee-server#827). Same as ee-production,
# but follows BRANCH_NAME like the submodules do, falling back to TOOLJET_MCP_REF (main by default).
FROM node:22.23.4 AS mcp-builder
WORKDIR /mcp
ARG BRANCH_NAME
ARG TOOLJET_MCP_REF=main
RUN --mount=type=secret,id=github_token \
    TOKEN=$(cat /run/secrets/github_token) && \
    export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.https://x-access-token:${TOKEN}@github.com/.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/" && \
    git clone https://github.com/ToolJet/tooljet-mcp.git . && \
    if [ -n "${BRANCH_NAME}" ] && git ls-remote --exit-code --heads origin "${BRANCH_NAME}"; then \
      git checkout "${BRANCH_NAME}"; \
    else \
      echo "Branch ${BRANCH_NAME} not found in tooljet-mcp, using ${TOOLJET_MCP_REF}" && \
      git checkout --detach "${TOOLJET_MCP_REF}"; \
    fi
RUN npm ci && npm run build:plugin && node scripts/install-app-test-runtime.mjs

# Custom component SDK (private), packed for app projects (TOOLJET_SDK_SPEC below) and served to a teammate's
# `tooljet app install` at /api/code-mode/cli/custom-component-sdk.tgz: npm's published SDK is older. Follows BRANCH_NAME
# like tooljet-mcp, falling back to CUSTOM_COMPONENT_SDK_REF (the SDK's main
# branch by default; pass a commit to pin one).
FROM node:22.23.4 AS sdk-builder
WORKDIR /sdk
ARG BRANCH_NAME
ARG CUSTOM_COMPONENT_SDK_REF=main
RUN --mount=type=secret,id=github_token \
    TOKEN=$(cat /run/secrets/github_token) && \
    export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.https://x-access-token:${TOKEN}@github.com/.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/" && \
    git clone https://github.com/ToolJet/custom-component-sdk.git . && \
    if [ -n "${BRANCH_NAME}" ] && git ls-remote --exit-code --heads origin "${BRANCH_NAME}"; then \
      git checkout "${BRANCH_NAME}"; \
    else \
      echo "Branch ${BRANCH_NAME} not found in custom-component-sdk, using ${CUSTOM_COMPONENT_SDK_REF}" && \
      git checkout --detach "${CUSTOM_COMPONENT_SDK_REF}"; \
    fi
RUN npm ci && npm run build && mkdir -p /out && \
    mv "/out/$(npm pack --ignore-scripts --silent --pack-destination /out | tail -n 1)" /out/custom-component-sdk.tgz

FROM node:22.23.4 AS builder
# Fix for JS heap limit allocation issue
ENV NODE_OPTIONS="--max-old-space-size=4096"

# Build nsjail for Python sandboxing
RUN apt-get update && apt-get install -y --no-install-recommends \
    autoconf \
    bison \
    flex \
    gcc \
    g++ \
    libprotobuf-dev \
    libnl-route-3-dev \
    libtool \
    make \
    pkg-config \
    protobuf-compiler \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /build-nsjail
RUN git clone --depth 1 --branch 3.4 https://github.com/google/nsjail.git && \
    cd nsjail && \
    make && \
    strip nsjail

# Build Python runtime with pre-installed packages
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    python3-pip \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

RUN python3 -m venv /opt/python-runtime

RUN /opt/python-runtime/bin/pip install --no-cache-dir --upgrade pip setuptools wheel && \
    /opt/python-runtime/bin/pip install --no-cache-dir \
    numpy==1.26.4 \
    pandas==2.2.1 \
    requests==2.31.0 \
    httpx==0.27.0 \
    python-dateutil==2.9.0 \
    pytz==2024.1 \
    pydantic==2.6.4 \
    typing-extensions==4.10.0

RUN mkdir -p /app
WORKDIR /app

# GitHub token is a BuildKit secret (--secret id=github_token), mounted only for the steps that
# fetch private repos and passed to git via env, so it never lands in a layer, the image config
# or the build provenance like a build arg does.
ARG BRANCH_NAME
ARG REPO_URL=https://github.com/ToolJet/ToolJet.git

RUN git config --global http.version HTTP/1.1
RUN git config --global http.postBuffer 524288000
RUN git clone ${REPO_URL} .

# Checkout BRANCH_NAME if it exists, otherwise the LTS branch .gitmodules tracks in the build context
COPY ./.gitmodules /tmp/context.gitmodules
RUN if git show-ref --verify --quiet refs/heads/${BRANCH_NAME} || \
       git ls-remote --exit-code --heads origin ${BRANCH_NAME}; then \
      git checkout ${BRANCH_NAME}; \
    else \
      FALLBACK=$(git config -f /tmp/context.gitmodules submodule.server/ee.branch) || \
        { echo "No branch set for server/ee in .gitmodules"; exit 1; }; \
      echo "Branch ${BRANCH_NAME} not found, falling back to ${FALLBACK}"; \
      git checkout "${FALLBACK}"; \
    fi

# Handle submodules - try normal submodule update first, if it fails clone directly from base repo.
# On a fork, where the pinned commit is unreachable, the script takes the same-named branch, else the one .gitmodules tracks
COPY ./docker/LTS/submodule-checkout.sh /tmp/submodule-checkout.sh
RUN --mount=type=secret,id=github_token \
    TOKEN=$(cat /run/secrets/github_token) && \
    export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.https://x-access-token:${TOKEN}@github.com/.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/" && \
    if git submodule update --init --recursive; then \
  echo "Submodules initialized successfully"; \
  # Follow a same-named submodule branch only when it contains the pinned commit (HEAD after
  # update), else keep the pin: a stale branch builds EE code older than this checkout.
  git submodule foreach " \
    if git fetch -q origin ${BRANCH_NAME} 2>/dev/null && \
       git merge-base --is-ancestor HEAD FETCH_HEAD; then \
      git checkout -B ${BRANCH_NAME} FETCH_HEAD; \
    else \
      echo 'Submodule \$name: no ${BRANCH_NAME} branch containing the pinned commit, keeping the pin'; \
    fi"; \
else \
  echo "Submodule update failed, likely a forked repo. Cloning EE submodules directly from base repo."; \
  # Clone frontend/ee submodule directly
  if [ ! -d "frontend/ee" ]; then \
    mkdir -p frontend/ee; \
    git clone https://github.com/ToolJet/ee-frontend.git frontend/ee; \
  fi; \
  # Clone server/ee submodule directly
  if [ ! -d "server/ee" ]; then \
    mkdir -p server/ee; \
    git clone https://github.com/ToolJet/ee-server.git server/ee; \
  fi; \
  for sm in frontend/ee server/ee; do \
    (cd "$sm" && name="$sm" toplevel=/app sha1=$(git -C /app rev-parse "HEAD:$sm") sh /tmp/submodule-checkout.sh) || exit 1; \
  done; \
fi

# Scripts for building
COPY ./package.json ./package.json

# Build plugins
COPY ./plugins/package.json ./plugins/package-lock.json ./plugins/
# Pin ibm_db's clidriver to a build linked against glibc <=2.14. The runtime stage
# is now bookworm (glibc 2.36) so this pin is no longer strictly required, but the
# older clidriver is forward-compatible and keeping it avoids re-testing ibm_db.
# Safe to drop later if you want the current driver.
ENV IBM_DB_INSTALLER_URL=https://public.dhe.ibm.com/ibmdl/export/pub/software/data/db2/drivers/odbc_cli/v11.5.9
RUN npm --prefix plugins install
COPY ./plugins/ ./plugins/
RUN NODE_ENV=production npm --prefix plugins run build
RUN npm --prefix plugins prune --production

ENV TOOLJET_EDITION=ee

# Copy shared widget-definitions package (required by frontend + server file: dependency)
COPY ./packages/widget-definitions/package.json ./packages/widget-definitions/package.json
COPY ./packages/widget-definitions/src/ ./packages/widget-definitions/src/

# Build frontend
COPY ./frontend/package.json ./frontend/package-lock.json ./frontend/
RUN npm --prefix frontend install
COPY ./frontend/ ./frontend/
RUN npm --prefix frontend run build --production
RUN npm --prefix frontend prune --production

ENV NODE_ENV=production
ENV TOOLJET_EDITION=ee

# Build server
COPY ./server/package.json ./server/package-lock.json ./server/
RUN npm --prefix server install
COPY ./server/ ./server/
RUN node server/scripts/compress-templates.js
RUN npm install -g @nestjs/cli
RUN npm install -g copyfiles
RUN npm --prefix server run build

# Built-in component packs: each pack in packs/builtin.json is built with the custom component CLI (cli/) into
# server/builtin-packs, which the server serves to every workspace like native widgets.
COPY ./cli/ ./cli/
COPY ./packs/ ./packs/
RUN npm --prefix cli ci --include=dev && npm --prefix cli run build && node packs/build-builtin.mjs --install
# The same CLI, packed for GET /api/code-mode/cli/tooljet-cli.tgz: `npm i -g` from the instance installs the CLI
# that matches this server (server/scripts/pack-cli.sh).
RUN server/scripts/pack-cli.sh
# The security scanner for Code mode apps (ee/app-security runs it in a child process).
RUN npm --prefix server/ee/packages/app-scanner ci --omit=dev

# ---------------------------------------------------------------------------
# Runtime stage
# Moved from node:22.15.1-bullseye to bookworm. Debian 11 reached end-of-life on
# 31 Aug 2026, so bullseye-security no longer publishes a valid Release file and
# apt-get update fails with exit 100. Bookworm also matches the builder stage,
# which fixes the libprotobuf ABI mismatch for the copied nsjail binary.
# ---------------------------------------------------------------------------
FROM node:22.23.4-bookworm

RUN apt-get update -yq \
    && apt-get install curl gnupg zip -yq \
    && apt-get install -yq build-essential \
    && apt-get clean -y

# copy postgrest executable
COPY --from=postgrest/postgrest:v12.2.0 /bin/postgrest /bin

# Node 22.15.1 ships tz 2025a, missing the Canada DST change of 1 Nov 2026; ICU 2026e files from unicode-org/icu-data. Remove when Node tz >= 2026e.
COPY ./docker/icu-tz /usr/local/share/icu-tz
ENV ICU_TIMEZONE_FILES_DIR=/usr/local/share/icu-tz
RUN node -e "if (process.versions.tz < '2026e') throw new Error('stale tz data: ' + process.versions.tz)"

ENV NODE_ENV=production
ENV TOOLJET_EDITION=ee
ENV NODE_OPTIONS="--max-old-space-size=4096"
# Redis binaries come from the official Docker image, not packages.redis.io:
# that apt repo was re-signed with a key it does not publish, so its packages cannot be verified.
# 8.2 is the newest line the official image builds for bookworm.
COPY --from=redis:8.2.13-bookworm /usr/local/bin/redis-server /usr/local/bin/redis-cli /usr/bin/
# NOTE: libprotobuf23 (bullseye) -> libprotobuf32 (bookworm). This is the version
# nsjail was actually linked against in the builder stage.
# preview.sh runs Redis as this user; the apt package used to create it
RUN useradd --system --user-group --home-dir /var/lib/redis --shell /usr/sbin/nologin redis \
    && redis-server --version \
    && apt-get update && apt-get install -y freetds-dev libaio1 libxml2 wget supervisor libprotobuf32 libnl-route-3-200 python3 python3-pip

# Install Instantclient Basic Light Oracle and Dependencies
WORKDIR /opt/oracle
RUN wget https://tooljet-plugins-production.s3.us-east-2.amazonaws.com/marketplace-assets/oracledb/instantclients/instantclient-basiclite-linuxx64.zip && \
    wget https://tooljet-plugins-production.s3.us-east-2.amazonaws.com/marketplace-assets/oracledb/instantclients/instantclient-basiclite-linux.x64-11.2.0.4.0.zip && \
    unzip instantclient-basiclite-linuxx64.zip && rm -f instantclient-basiclite-linuxx64.zip && \
    unzip instantclient-basiclite-linux.x64-11.2.0.4.0.zip && rm -f instantclient-basiclite-linux.x64-11.2.0.4.0.zip && \
    cd /opt/oracle/instantclient_21_10 && rm -f *jdbc* *occi* *mysql* *mql1* *ipc1* *jar uidrvci genezi adrci && \
    cd /opt/oracle/instantclient_11_2 && rm -f *jdbc* *occi* *mysql* *mql1* *ipc1* *jar uidrvci genezi adrci && \
    echo /opt/oracle/instantclient* > /etc/ld.so.conf.d/oracle-instantclient.conf && ldconfig
# Set the Instant Client library paths
# NOTE: LD_LIBRARY_PATH given an explicit default to silence the UndefinedVar warning
ENV LD_LIBRARY_PATH="/opt/oracle/instantclient_11_2:/opt/oracle/instantclient_21_10"

# Copy nsjail and Python runtime from builder
COPY --from=builder /build-nsjail/nsjail/nsjail /usr/local/bin/nsjail
RUN chmod 755 /usr/local/bin/nsjail

COPY --from=builder /opt/python-runtime /opt/python-runtime

# Create nsjail config directory and Python execution temp directory
RUN mkdir -p /etc/nsjail /tmp/python-exec && chmod 1777 /tmp/python-exec

WORKDIR /

# copy npm scripts
COPY --from=builder /app/package.json ./app/package.json
# copy plugins dependencies
COPY --from=builder /app/plugins/dist ./app/plugins/dist
COPY --from=builder /app/plugins/client.js ./app/plugins/client.js
COPY --from=builder /app/plugins/node_modules ./app/plugins/node_modules
COPY --from=builder /app/plugins/packages/common ./app/plugins/packages/common
COPY --from=builder /app/plugins/package.json ./app/plugins/package.json
# copy frontend build
COPY --from=builder /app/frontend/build ./app/frontend/build
# copy widget-definitions (server node_modules symlinks to this)
COPY --from=builder /app/packages/widget-definitions ./app/packages/widget-definitions
# copy server build
COPY --from=builder /app/server/package.json ./app/server/package.json
COPY --from=builder /app/server/.version ./app/server/.version
COPY --from=builder /app/server/ee/keys ./app/server/ee/keys
COPY --from=builder /app/server/node_modules ./app/server/node_modules
COPY --from=builder /app/server/templates ./app/server/templates
COPY --from=builder /app/server/scripts ./app/server/scripts
COPY --from=builder /app/server/dist ./app/server/dist
COPY --from=builder /app/server/builtin-packs ./app/server/builtin-packs
COPY --from=builder /app/server/code-mode-cli ./app/server/code-mode-cli
# Copy nsjail configuration for Python sandboxing
COPY --from=builder /app/server/ee/workflows/nsjail/python-execution.cfg /etc/nsjail/python-execution.cfg
# tooljet-mcp bundle for the socket relay. data/ must sit next to mcp/, not inside it (bundle
# resolves it as ../data); package.json ships for its "type":"module". Copy all of bundle/:
# index.js imports its chunk-*.js siblings.
COPY --from=mcp-builder /mcp/bundle/ ./app/mcp/
COPY --from=mcp-builder /mcp/package.json ./app/mcp/package.json
COPY --from=mcp-builder /mcp/data ./app/data
# App tests: the harness, its types, the nsjail profile and the packages it loads (jsdom, esbuild, Testing Library).
# Each test file runs in jsdom inside nsjail; like RunPy, that needs the container's seccomp profile to be Unconfined.
COPY --from=mcp-builder /mcp/app-test-runtime ./app/app-test-runtime

# Code mode: the MCP's code app tools run the `tooljet` CLI, install the SDK into each project and keep projects
# under TOOLJET_CODE_APP_ROOT; the server scans Code mode apps with the app scanner. The render check stays off
# (no browser in this image).
COPY --from=builder /app/server/ee/packages/app-scanner ./app/server/ee/packages/app-scanner
# The SDK as a folder, not the tarball: npm links a folder, and the app scanner skips links, while a tarball entry
# resolves outside the registry and fails its lockfile host check (the SDK has no dependencies of its own).
COPY --from=sdk-builder /out/custom-component-sdk.tgz /tmp/custom-component-sdk.tgz
RUN mkdir -p /app/code-mode/custom-component-sdk /app/code-mode/apps && \
    tar -xzf /tmp/custom-component-sdk.tgz -C /app/code-mode/custom-component-sdk --strip-components=1 && \
    mv /tmp/custom-component-sdk.tgz ./app/server/code-mode-cli/custom-component-sdk.tgz && \
    npm install -g ./app/server/code-mode-cli/tooljet-cli.tgz && tooljet --version
ENV TOOLJET_SDK_SPEC=file:/app/code-mode/custom-component-sdk \
    TOOLJET_CODE_APP_ROOT=/app/code-mode/apps \
    TOOLJET_APP_SCANNER_BIN=/app/server/ee/packages/app-scanner/bin/tj-app-scan.js \
    MCP_RENDER_AUDIT_ENABLED=false \
    MCP_APP_TEST_NSJAIL=/usr/local/bin/nsjail

WORKDIR /app

# Install PostgreSQL
# NOTE: apt-key is deprecated on bookworm and removed in trixie. Switched to the
# signed-by keyring pattern already used above for Redis.
# NOTE: repo suite changed bullseye-pgdg -> bookworm-pgdg. postgresql-13 is
# published for bookworm-pgdg, so the major version and all paths stay at 13.
USER root
RUN wget --quiet -O - https://www.postgresql.org/media/keys/ACCC4CF8.asc \
      | gpg --dearmor -o /usr/share/keyrings/postgresql-archive-keyring.gpg
RUN echo "deb [signed-by=/usr/share/keyrings/postgresql-archive-keyring.gpg] http://apt.postgresql.org/pub/repos/apt/ bookworm-pgdg main" \
      | tee /etc/apt/sources.list.d/pgdg.list
RUN apt-get update && apt-get -y install postgresql-13 postgresql-client-13 supervisor --fix-missing


# Explicitly create PG main directory with correct ownership
RUN mkdir -p /var/lib/postgresql/13/main && \
    chown -R postgres:postgres /var/lib/postgresql

RUN mkdir -p /var/log/supervisor /var/run/postgresql && \
    chown -R postgres:postgres /var/run/postgresql /var/log/supervisor

# Remove existing data and create directory with proper ownership
RUN rm -rf /var/lib/postgresql/13/main && \
    mkdir -p /var/lib/postgresql/13/main && \
    chown -R postgres:postgres /var/lib/postgresql

# Initialize PostgreSQL
RUN su - postgres -c "/usr/lib/postgresql/13/bin/initdb -D /var/lib/postgresql/13/main"

# Configure Redis for BullMQ
RUN mkdir -p /etc/redis /var/lib/redis /var/log/redis && \
    chown -R redis:redis /var/lib/redis /var/log/redis && \
    chmod 755 /var/lib/redis /var/log/redis

# Copy Redis configuration
COPY ./docker/LTS/ee/redis.conf /etc/redis/redis.conf
RUN chown redis:redis /etc/redis/redis.conf && \
    chmod 644 /etc/redis/redis.conf

# Configure Supervisor to manage PostgREST and ToolJet
# Note: PostgreSQL and Redis are started directly in preview.sh
RUN echo "[supervisord] \n" \
    "nodaemon=true \n" \
    "user=root \n" \
    "\n" \
    "[program:postgrest] \n" \
    "command=/bin/postgrest \n" \
    "autostart=true \n" \
    "autorestart=true \n" \
    "stderr_logfile=/dev/stdout \n" \
    "stderr_logfile_maxbytes=0 \n" \
    "stdout_logfile=/dev/stdout \n" \
    "stdout_logfile_maxbytes=0 \n" \
    "\n" \
    "[program:tooljet] \n" \
    "user=root \n" \
    "command=/bin/bash -c '/app/server/scripts/boot.sh' \n" \
    "autostart=true \n" \
    "autorestart=true \n" \
    "stderr_logfile=/dev/stdout \n" \
    "stderr_logfile_maxbytes=0 \n" \
    "stdout_logfile=/dev/stdout \n" \
    "stdout_logfile_maxbytes=0 \n" | sed 's/ //' > /etc/supervisor/conf.d/supervisord.conf

# ENV defaults
ENV TOOLJET_HOST=http://localhost \
    PORT=80 \
    NODE_ENV=production \
    PG_DB=tooljet_production \
    PG_USER=postgres \
    PG_PASS=postgres \
    PG_HOST=localhost \
    ENABLE_TOOLJET_DB=true \
    TOOLJET_DB_HOST=localhost \
    TOOLJET_DB_USER=postgres \
    TOOLJET_DB_PASS=postgres \
    TOOLJET_DB=tooljet_db \
    PGRST_HOST=http://localhost:3000 \
    PGRST_DB_URI=postgres://postgres:postgres@localhost/tooljet_db \
    PGRST_JWT_SECRET=r9iMKoe5CRMgvJBBtp4HrqN7QiPpUToj \
    PGRST_DB_PRE_CONFIG=postgrest.pre_config \
    REDIS_HOST=localhost \
    REDIS_PORT=6379 \
    REDIS_DB=0 \
    REDIS_TLS_ENABLED=false \
    ORM_LOGGING=true \
    DEPLOYMENT_PLATFORM=docker:local \
    HOME=/home/appuser \
    TERM=xterm


RUN chmod +x ./server/scripts/preview.sh
# Set the entrypoint
ENTRYPOINT ["./server/scripts/preview.sh"]
