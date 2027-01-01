# Own stage (Alpine 3.24, matches final stage) so the venv links against the final image's python3.
FROM alpine:3.24 AS python-builder

RUN apk add --no-cache python3 py3-pip

# Alpine's python3 ships without ensurepip, so the venv is created without pip and the system pip installs into it.
RUN python3 -m venv --without-pip /opt/python-runtime && \
    python3 -m pip --python /opt/python-runtime/bin/python install --no-cache-dir \
    pip setuptools wheel \
    numpy==2.3.2 \
    pandas==2.3.3 \
    requests==2.31.0 \
    httpx==0.27.0 \
    python-dateutil==2.9.0 \
    pytz==2024.1 \
    pydantic==2.12.5 \
    typing-extensions==4.14.1


# tooljet-mcp, for the self-hosted MCP-over-socket relay (ee-server#827).
# Use tooljet-mcp main by default; TOOLJET_MCP_REF can override the ref.
# The GitHub token is a BuildKit secret (github_token), so it stays out of the layers and the build cache.
FROM node:22.23.4-alpine3.24 AS mcp-builder
RUN apk add --no-cache git
WORKDIR /mcp
ARG TOOLJET_MCP_REF=main
RUN --mount=type=secret,id=github_token \
    TOKEN=$(cat /run/secrets/github_token) && \
    export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.https://x-access-token:${TOKEN}@github.com/.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/" && \
    git clone https://github.com/ToolJet/tooljet-mcp.git . && \
    git checkout --detach "${TOOLJET_MCP_REF}"
RUN npm ci && npm run build:plugin


# Custom component SDK (private), packed for Code mode app projects (TOOLJET_SDK_SPEC below) and served to a teammate's
# `tooljet app install` at /api/code-mode/cli/custom-component-sdk.tgz: npm's published SDK is older.
# Builds CUSTOM_COMPONENT_SDK_REF, the SDK's main branch by default; pass a commit to pin one.
# The GitHub token is a BuildKit secret (github_token), so it stays out of the layers and the build cache.
FROM node:22.23.4-alpine3.24 AS sdk-builder
RUN apk add --no-cache git
WORKDIR /sdk
ARG CUSTOM_COMPONENT_SDK_REF=main
RUN --mount=type=secret,id=github_token \
    TOKEN=$(cat /run/secrets/github_token) && \
    export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="url.https://x-access-token:${TOKEN}@github.com/.insteadOf" GIT_CONFIG_VALUE_0="https://github.com/" && \
    git clone https://github.com/ToolJet/custom-component-sdk.git . && \
    git checkout --detach "${CUSTOM_COMPONENT_SDK_REF}"
RUN npm ci && npm run build && mkdir -p /out && \
    mv "/out/$(npm pack --ignore-scripts --silent --pack-destination /out | tail -n 1)" /out/custom-component-sdk.tgz


FROM node:22.23.4-alpine3.24 AS builder

# Fix for JS heap limit allocation issue
ENV NODE_OPTIONS="--max-old-space-size=4096"

# Toolchain for native Node modules (built for musl here) plus the tools the build steps use.
RUN apk add --no-cache \
    bash \
    git \
    python3 \
    make \
    g++ \
    linux-headers \
    freetds-dev \
    curl \
    ca-certificates \
    tar \
    xz

RUN npm i -g npm@10.9.9 && npm cache clean --force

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

ENV POSTGREST_VERSION=v12.2.0

# The static PostgREST build has no libc dependency, so it runs on musl unchanged.
RUN curl -Lo postgrest.tar.xz https://github.com/PostgREST/postgrest/releases/download/${POSTGREST_VERSION}/postgrest-v12.2.0-linux-static-x64.tar.xz && \
    tar -xf postgrest.tar.xz && \
    mv postgrest /postgrest && \
    rm postgrest.tar.xz && \
    chmod +x /postgrest

FROM node:22.23.4-alpine3.24

# Same runtime tool set as the Debian image (curl, wget, gnupg, git, openssh-client…) so the two scans compare
# like for like. Alpine names: postgresql17-client = postgresql-client (17 on trixie), procps-ng = procps,
# libcap-utils = libcap2-bin. findutils gives the entrypoint GNU xargs (-d). nsjail pulls in libprotobuf and libnl3.
RUN apk upgrade --no-cache && \
    apk add --no-cache \
    bash \
    curl \
    tini \
    wget \
    gnupg \
    unzip \
    ca-certificates \
    xz \
    tar \
    postgresql17-client \
    libaio \
    libnsl \
    gcompat \
    libxml2 \
    git \
    openssh-client \
    freetds-dev \
    python3 \
    procps-ng \
    libcap-utils \
    findutils \
    redis \
    nsjail

# Oracle Instant Client is built for glibc: gcompat supplies the glibc loader, and 11.2 wants libnsl.so.1
# (Alpine's libnsl is .so.3). Needs testing with the Oracle data source.
RUN ln -sf /usr/lib/libnsl.so.3 /usr/lib/libnsl.so.1

ENV PATH=/opt/python-runtime/bin:$PATH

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
    cd /opt/oracle/instantclient_11_2 && rm -f *jdbc* *occi* *mysql* *mql1* *ipc1* *jar uidrvci genezi adrci
# musl has no ld.so.conf/ldconfig, so the library path is the only lookup (the Debian image sets it too).
ENV LD_LIBRARY_PATH="/opt/oracle/instantclient_11_2:/opt/oracle/instantclient_21_10:${LD_LIBRARY_PATH}"

RUN rm -f *.zip *.key

WORKDIR /

RUN mkdir -p /app

# The node image's own "node" user holds UID 1000; remove it so appuser gets UID 1000 as in the Debian image.
RUN deluser --remove-home node && (delgroup node 2>/dev/null || true) && \
    adduser -D -u 1000 -h /home/appuser -s /bin/sh appuser

# nsjail from Alpine's package, setuid as in the Debian image, and at the same path.
RUN chmod 4755 /usr/bin/nsjail && ln -s /usr/bin/nsjail /usr/local/bin/nsjail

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

# printf, not echo: Alpine's /bin/sh (BusyBox ash) does not turn \n into a newline in echo.
RUN mv /usr/local/bin/postgrest /usr/local/bin/postgrest-original && \
    printf '#!/bin/bash\nexec /usr/local/bin/postgrest-original "$@" 2>&1 | sed "s/^/[PostgREST] /"\n' > /usr/local/bin/postgrest && \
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
    MCP_RENDER_AUDIT_ENABLED=false
COPY ./docker/LTS/ee/ee-entrypoint.sh ./app/server/ee-entrypoint.sh

# tooljet-mcp bundle for the socket relay (ee-server#827). data/ must sit next to mcp/,
# not inside it — bundle resolves it as ../data. package.json ships for its "type":"module". The whole
# bundle/ folder: index.js imports the chunk files next to it.
COPY --from=mcp-builder --chown=appuser:0 /mcp/bundle/ ./app/mcp/
COPY --from=mcp-builder --chown=appuser:0 /mcp/package.json ./app/mcp/package.json
COPY --from=mcp-builder --chown=appuser:0 /mcp/data ./app/data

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

# Alpine's redis package installs /etc/redis.conf, but the entrypoint includes /etc/redis/redis.conf:
# ship the repo's config there, as ee-preview.Dockerfile does.
COPY ./docker/LTS/ee/redis.conf /etc/redis/redis.conf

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

# Alpine installs tini at /sbin/tini (Debian: /usr/bin/tini).
ENTRYPOINT ["/sbin/tini", "-g", "--", "./server/ee-entrypoint.sh"]
