# Own stage (Debian 13, matches final stage) so node:22.23.4 builder stays untouched.
FROM debian:13-slim AS python-builder

# Unversioned python3 = trixie default (3.13).
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-venv \
    python3-pip \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

# Create isolated Python environment
RUN python3 -m venv /opt/python-runtime

# Upgrade pip and install common packages
RUN /opt/python-runtime/bin/pip install --no-cache-dir --upgrade pip setuptools wheel && \
    /opt/python-runtime/bin/pip install --no-cache-dir \
    numpy==2.1.3 \
    pandas==2.2.3 \
    requests==2.31.0 \
    httpx==0.27.0 \
    python-dateutil==2.9.0 \
    pytz==2024.1 \
    pydantic==2.9.2 \
    typing-extensions==4.12.2


# tooljet-mcp, for the self-hosted MCP-over-socket relay (ee-server#827).
# Use tooljet-mcp main by default; TOOLJET_MCP_REF can override the ref.
# The GitHub token is a BuildKit secret (github_token), so it stays out of the layers and the build cache.
FROM node:22.23.4 AS mcp-builder
WORKDIR /mcp
ARG TOOLJET_MCP_REF=main
RUN --mount=type=secret,id=github_token \
    TOKEN=$(cat /run/secrets/github_token) && \
    export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.https://x-access-token:${TOKEN}@github.com/.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/" && \
    git clone https://github.com/ToolJet/tooljet-mcp.git . && \
    git checkout --detach "${TOOLJET_MCP_REF}"
RUN npm ci && npm run build:plugin && node scripts/install-app-test-runtime.mjs


# Custom component SDK (private), packed for Code mode app projects (TOOLJET_SDK_SPEC below) and served to a teammate's
# `tooljet app install` at /api/code-mode/cli/custom-component-sdk.tgz: npm's published SDK is older.
# Builds CUSTOM_COMPONENT_SDK_REF, the SDK's main branch by default; pass a commit to pin one.
# The GitHub token is a BuildKit secret (github_token), so it stays out of the layers and the build cache.
FROM node:22.23.4 AS sdk-builder
WORKDIR /sdk
ARG CUSTOM_COMPONENT_SDK_REF=main
RUN --mount=type=secret,id=github_token \
    TOKEN=$(cat /run/secrets/github_token) && \
    export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.https://x-access-token:${TOKEN}@github.com/.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/" && \
    git clone https://github.com/ToolJet/custom-component-sdk.git . && \
    git checkout --detach "${CUSTOM_COMPONENT_SDK_REF}"
RUN npm ci && npm run build && mkdir -p /out && \
    mv "/out/$(npm pack --ignore-scripts --silent --pack-destination /out | tail -n 1)" /out/custom-component-sdk.tgz


FROM node:22.23.4 AS builder

# Fix for JS heap limit allocation issue
ENV NODE_OPTIONS="--max-old-space-size=4096"

RUN npm i -g npm@10.9.9 && npm cache clean --force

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

RUN mkdir -p /app
WORKDIR /app

# GitHub token is a BuildKit secret (--secret id=github_token), mounted only for the steps that
# fetch private repos and passed to git via env, so it never lands in a layer, the image config
# or the build provenance like a build arg does.
ARG BRANCH_NAME

RUN git config --global http.version HTTP/1.1
RUN git config --global http.postBuffer 524288000
RUN git clone https://github.com/ToolJet/ToolJet.git .

# The branch name needs to be changed the branch with modularisation in CE repo
RUN git checkout ${BRANCH_NAME}

# Checkout the same branch in submodules if it exists, otherwise the branch .gitmodules tracks
COPY ./docker/LTS/submodule-checkout.sh /tmp/submodule-checkout.sh
RUN --mount=type=secret,id=github_token \
    TOKEN=$(cat /run/secrets/github_token) && \
    export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.https://x-access-token:${TOKEN}@github.com/.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/" && \
    git submodule update --init --recursive && \
    git submodule foreach 'sh /tmp/submodule-checkout.sh'

# Scripts for building
COPY ./package.json ./package.json

# Build plugins
COPY ./plugins/package.json ./plugins/package-lock.json ./plugins/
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
RUN npm --prefix frontend run build --production && npm --prefix frontend prune --production

ENV NODE_ENV=production
ENV TOOLJET_EDITION=ee

# Build server
COPY ./server/package.json ./server/package-lock.json ./server/
RUN npm --prefix server ci --omit=dev
COPY ./server/ ./server/
RUN node server/scripts/compress-templates.js
RUN npm install -g @nestjs/cli && npm install -g copyfiles
RUN npm --prefix server run build && npm prune --production --prefix server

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

# Install dependencies for PostgREST, curl, tar, etc.
RUN apt-get update && apt-get install -y \
    curl ca-certificates tar \
    && rm -rf /var/lib/apt/lists/*

ENV POSTGREST_VERSION=v12.2.0

RUN curl -Lo postgrest.tar.xz https://github.com/PostgREST/postgrest/releases/download/${POSTGREST_VERSION}/postgrest-v12.2.0-linux-static-x64.tar.xz && \
    tar -xf postgrest.tar.xz && \
    mv postgrest /postgrest && \
    rm postgrest.tar.xz && \
    chmod +x /postgrest

FROM debian:13-slim

RUN apt-get update && \
    apt-get install -y --no-install-recommends \
    curl \
    tini \
    wget \
    gnupg \
    unzip \
    ca-certificates \
    xz-utils \
    tar \
    postgresql-client \
    libaio1t64 \
    libxml2 \
    git \
    openssh-client \
    freetds-dev \
    python3 \
    python3-venv \
    libprotobuf32t64 \
    libnl-route-3-200 \
    procps \
    libcap2-bin \
    && apt-get upgrade -y -o Dpkg::Options::="--force-confold" \
    && apt-get autoremove -y \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# Redis binaries come from the official Docker image, not packages.redis.io:
# that apt repo was re-signed with a key it does not publish, so its packages cannot be verified.
COPY --from=redis:8.12.2-trixie /usr/local/bin/redis-server /usr/local/bin/redis-cli /usr/bin/
# The apt package used to ship this file; ee-entrypoint.sh includes it.
# Same settings, minus the bundled search/JSON/bloom/timeseries modules, which ToolJet does not use.
RUN mkdir -p /etc/redis \
    && printf 'bind 127.0.0.1 -::1\nprotected-mode yes\nport 6379\nlogfile /var/log/redis/redis-server.log\ndir /var/lib/redis\n' > /etc/redis/redis.conf \
    && redis-server --version

# Oracle Instant Client needs libaio.so.1; trixie ships it as .so.1t64 (amd64 path).
RUN ln -sf /usr/lib/x86_64-linux-gnu/libaio.so.1t64 /usr/lib/x86_64-linux-gnu/libaio.so.1


RUN curl -O https://nodejs.org/dist/v22.23.4/node-v22.23.4-linux-x64.tar.xz \
    && tar -xf node-v22.23.4-linux-x64.tar.xz \
    && mv node-v22.23.4-linux-x64 /usr/local/lib/nodejs \
    && echo 'export PATH="/usr/local/lib/nodejs/bin:$PATH"' >> /etc/profile.d/nodejs.sh \
    && /bin/bash -c "source /etc/profile.d/nodejs.sh" \
    && rm node-v22.23.4-linux-x64.tar.xz
ENV PATH=/usr/local/lib/nodejs/bin:/opt/python-runtime/bin:$PATH

# Node 22.15.1 ships tz 2025a, missing the Canada DST change of 1 Nov 2026; ICU 2026e files from unicode-org/icu-data. Remove when Node tz >= 2026e.
COPY ./docker/icu-tz /usr/local/share/icu-tz
ENV ICU_TIMEZONE_FILES_DIR=/usr/local/share/icu-tz
RUN node -e "if (process.versions.tz < '2026e') throw new Error('stale tz data: ' + process.versions.tz)"

ENV NODE_ENV=production
ENV TOOLJET_EDITION=ee
ENV NODE_OPTIONS="--max-old-space-size=4096"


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
ENV LD_LIBRARY_PATH="/opt/oracle/instantclient_11_2:/opt/oracle/instantclient_21_10:${LD_LIBRARY_PATH}"

RUN rm -f *.zip *.key && apt-get clean && rm -rf /var/lib/apt/lists/*

WORKDIR /

RUN mkdir -p /app

RUN useradd --create-home --home-dir /home/appuser appuser

# Copy nsjail and Python runtime from builder
COPY --from=builder /build-nsjail/nsjail/nsjail /usr/local/bin/nsjail
# Not setuid: setuid nsjail lets the server user become container root.
RUN chmod 755 /usr/local/bin/nsjail

# Copy Python runtime with pre-installed packages
COPY --from=python-builder /opt/python-runtime /opt/python-runtime

# Copy nsjail configuration file
RUN mkdir -p /etc/nsjail
COPY --from=builder /app/server/ee/workflows/nsjail/python-execution.cfg /etc/nsjail/python-execution.cfg

# Create Python execution directories
RUN mkdir -p \
    /tmp/python-execution \
    /tmp/python-bundles \
    && chmod 1777 /tmp/python-execution \
    && chmod 1777 /tmp/python-bundles

# Use the PostgREST binary from the builder stage
COPY --from=builder --chown=appuser:0 /postgrest /usr/local/bin/postgrest

RUN mv /usr/local/bin/postgrest /usr/local/bin/postgrest-original && \
    echo '#!/bin/bash\nexec /usr/local/bin/postgrest-original "$@" 2>&1 | sed "s/^/[PostgREST] /"' > /usr/local/bin/postgrest && \
    chmod +x /usr/local/bin/postgrest


# Copy application with ownership set directly to avoid chown -R
COPY --from=builder --chown=appuser:0 /app/package.json ./app/package.json
COPY --from=builder --chown=appuser:0 /app/plugins/dist ./app/plugins/dist
COPY --from=builder --chown=appuser:0 /app/plugins/client.js ./app/plugins/client.js
COPY --from=builder --chown=appuser:0 /app/plugins/node_modules ./app/plugins/node_modules
COPY --from=builder --chown=appuser:0 /app/plugins/packages/common ./app/plugins/packages/common
COPY --from=builder --chown=appuser:0 /app/plugins/package.json ./app/plugins/package.json
COPY --from=builder --chown=appuser:0 /app/frontend/build ./app/frontend/build
# copy widget-definitions (server node_modules symlinks to this)
COPY --from=builder --chown=appuser:0 /app/packages/widget-definitions ./app/packages/widget-definitions
COPY --from=builder --chown=appuser:0 /app/server/package.json ./app/server/package.json
COPY --from=builder --chown=appuser:0 /app/server/.version ./app/server/.version
COPY --from=builder --chown=appuser:0 /app/server/ee/keys ./app/server/ee/keys
COPY --from=builder --chown=appuser:0 /app/server/node_modules ./app/server/node_modules
COPY --from=builder --chown=appuser:0 /app/server/templates ./app/server/templates
COPY --from=builder --chown=appuser:0 /app/server/scripts ./app/server/scripts
COPY --from=builder --chown=appuser:0 /app/server/dist ./app/server/dist
COPY --from=builder --chown=appuser:0 /app/server/builtin-packs ./app/server/builtin-packs
COPY --from=builder --chown=appuser:0 /app/server/code-mode-cli ./app/server/code-mode-cli
COPY --from=builder --chown=appuser:0 /app/server/ee/ai/assets ./app/server/ee/ai/assets

# Code mode: the MCP's code app tools run the `tooljet` CLI, install the SDK into each project and keep projects
# under TOOLJET_CODE_APP_ROOT; the server scans Code mode apps with the app scanner. The render check stays off
# (no browser in this image).
COPY --from=builder --chown=appuser:0 /app/server/ee/packages/app-scanner ./app/server/ee/packages/app-scanner
# The SDK as a folder, not the tarball: npm links a folder, and the app scanner skips links, while a tarball entry
# resolves outside the registry and fails its lockfile host check (the SDK has no dependencies of its own).
COPY --from=sdk-builder /out/custom-component-sdk.tgz /tmp/custom-component-sdk.tgz
RUN mkdir -p /app/code-mode/custom-component-sdk /app/code-mode/apps && \
    tar -xzf /tmp/custom-component-sdk.tgz -C /app/code-mode/custom-component-sdk --strip-components=1 && \
    mv /tmp/custom-component-sdk.tgz /app/server/code-mode-cli/custom-component-sdk.tgz && \
    npm install -g /app/server/code-mode-cli/tooljet-cli.tgz && tooljet --version && \
    chown -R appuser:0 /app/code-mode /app/server/code-mode-cli && chmod -R g=u /app/code-mode
ENV TOOLJET_SDK_SPEC=file:/app/code-mode/custom-component-sdk \
    TOOLJET_CODE_APP_ROOT=/app/code-mode/apps \
    TOOLJET_APP_SCANNER_BIN=/app/server/ee/packages/app-scanner/bin/tj-app-scan.js \
    MCP_RENDER_AUDIT_ENABLED=false \
    MCP_APP_TEST_NSJAIL=/usr/local/bin/nsjail
COPY ./docker/LTS/ee/ee-entrypoint.sh ./app/server/ee-entrypoint.sh

# tooljet-mcp bundle for the socket relay (ee-server#827). data/ must sit next to mcp/,
# not inside it — bundle resolves it as ../data. package.json ships for its "type":"module". The whole
# bundle/ folder: index.js imports the chunk files next to it.
COPY --from=mcp-builder --chown=appuser:0 /mcp/bundle/ ./app/mcp/
COPY --from=mcp-builder --chown=appuser:0 /mcp/package.json ./app/mcp/package.json
COPY --from=mcp-builder --chown=appuser:0 /mcp/data ./app/data
# App tests: the harness, its types, the nsjail profile and the packages it loads (jsdom, esbuild, Testing Library).
# Each test file runs in jsdom inside nsjail; like RunPy, that needs the container's seccomp profile to be Unconfined.
COPY --from=mcp-builder --chown=appuser:0 /mcp/app-test-runtime ./app/app-test-runtime

# Set group write permissions for frontend build files to support RedHat arbitrary user assignment
RUN chmod -R g+w /app/frontend/build

# Create directory /home/appuser and set ownership to appuser
RUN mkdir -p /home/appuser \
    && chown -R appuser:0 /home/appuser \
    && chmod g+s /home/appuser \
    && chmod -R g=u /home/appuser \
    && npm cache clean --force

# Bake AWS RDS cert bundle as fallback for deployments with no outbound internet access
RUN mkdir -p /home/appuser/certs \
    && (wget -O /home/appuser/certs/global-bundle.pem https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem \
        || echo "Warning: bake-time RDS cert download failed, image will rely on runtime refresh only") \
    && chown -R appuser:0 /home/appuser/certs \
    && chmod -R g=u /home/appuser/certs

# Create gitsync directory with proper permissions for RedHat/OpenShift arbitrary UID support
RUN mkdir -p /app/server/tooljet/gitsync \
      && chown -R appuser:0 /app/server/tooljet \
      && chmod -R 2770 /app/server/tooljet/gitsync

# Create rsyslog directory for audit logs with proper permissions
RUN mkdir -p /home/appuser/rsyslog \
    && chown -R appuser:0 /home/appuser/rsyslog \
    && chmod g+s /home/appuser/rsyslog \
    && chmod -R g=u /home/appuser/rsyslog

# Create directory /tmp/.npm/npm-cache/ and set ownership to appuser
RUN mkdir -p /tmp/.npm/npm-cache/ \
    && chown -R appuser:0 /tmp/.npm/npm-cache/ \
    && chmod g+s /tmp/.npm/npm-cache/ \
    && chmod -R g=u /tmp/.npm/npm-cache \
    && npm cache clean --force

# Set npm cache directory globally
RUN npm config set cache /tmp/.npm/npm-cache/ --global
ENV npm_config_cache /tmp/.npm/npm-cache/

# Create directory /tmp/.npm/npm-cache/_logs and set ownership to appuser
RUN mkdir -p /tmp/.npm/npm-cache/_logs \
    && chown -R appuser:0 /tmp/.npm/npm-cache/_logs \
    && chmod g+s /tmp/.npm/npm-cache/_logs \
    && chmod -R g=u /tmp/.npm/npm-cache/_logs

# Create Redis data, log, and configuration directories
RUN mkdir -p /var/lib/redis /var/log/redis /etc/redis \
    && chown -R appuser:0 /var/lib/redis /var/log/redis /etc/redis \
    && chmod g+s /var/lib/redis /var/log/redis /etc/redis \
    && chmod -R g=u /var/lib/redis /var/log/redis /etc/redis

ENV HOME=/home/appuser
# Switch back to appuser
USER appuser
WORKDIR /app

RUN npm install --prefix server --no-save dotenv@10.0.0 joi@17.13.8 && npm cache clean --force

ENTRYPOINT ["/usr/bin/tini", "-g", "--", "./server/ee-entrypoint.sh"]
