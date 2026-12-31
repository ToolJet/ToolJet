---
id: env-vars
title: Environment Variables
slug: /setup/env-vars/
description: Every environment variable a self-hosted ToolJet reads, grouped by what it configures.
toc_max_heading_level: 2
---

import { EnvExplorer, EnvGroup, Anchors } from '@site/src/components/EnvVars';

ToolJet reads its configuration from environment variables. With Docker Compose, you set them in the `.env` file next to `docker-compose.yaml`. On Kubernetes, AWS ECS and other platforms, you set them on the ToolJet container. ToolJet reads them when it starts, so restart ToolJet after you change one.

Only a handful are required: the address of your instance, two secret keys, and the connection details for PostgreSQL and PostgREST. Everything else is optional: each one turns on or tunes a feature, so you can add it when you need it. Pick a category below, or search for a variable by its name or by what it does. Select a variable's name to copy it.

<EnvExplorer>

<EnvGroup id="required-variables" label="Required" icon="key" summary="The address, secret keys and databases every deployment needs.">

## Required Variables {#required-variables}

Every ToolJet deployment needs these variables to start.

### ToolJet Server {#tooljet-server}

<Anchors ids="tooljet-host lockbox-configuration application-secret" />

| Variable | Description |
|---|---|
| `TOOLJET_HOST` | The public URL your users open ToolJet at, for example `https://tooljet.example.com`. |
| `LOCKBOX_MASTER_KEY` | A 32-byte hex string that encrypts data source credentials. Generate one with `openssl rand -hex 32`. |
| `SECRET_KEY_BASE` | A 64-byte hex string that encrypts session cookies. Generate one with `openssl rand -hex 64`. |

### Application Database {#database-configuration}

<Anchors ids="disabling-automatic-database--extension-creation-optional why-tooljet-requires-two-databases" />

ToolJet keeps two databases apart. `PG_DB` is ToolJet's own database: your applications, users and settings. `TOOLJET_DB`, below, holds the tables you create in ToolJet Database.

| Variable | Description |
|---|---|
| `PG_HOST` | PostgreSQL host. With Docker Compose and its built-in PostgreSQL, use `postgres`, so Docker's internal DNS resolves it. |
| `PG_PORT` | PostgreSQL port, usually `5432`. |
| `PG_USER` | PostgreSQL username. |
| `PG_PASS` | PostgreSQL password. |
| `PG_DB` | Name of ToolJet's application database. |
| `PGSSLMODE` | Optional. Set `require` to connect to PostgreSQL over SSL, as Amazon RDS for PostgreSQL 15 and later and Azure Database for PostgreSQL expect. ToolJet's server then checks the database's certificate against Node.js's trusted certificates and [`NODE_EXTRA_CA_CERTS`](#NODE_EXTRA_CA_CERTS). For Amazon RDS, set that to `/home/appuser/certs/global-bundle.pem`, which the image includes. It applies to `TOOLJET_DB` too. Use `require` rather than another value: the PostgREST that runs in the ToolJet container reads the same variable, and doesn't accept `no-verify`, or find a root certificate for `verify-ca` and `verify-full`. |
| `DATABASE_URL` | Optional. The database as one connection URL, instead of the separate variables. If your database doesn't support SSL, add `?sslmode=disable`, for example `postgres://PG_USER:PG_PASS@PG_HOST:5432/PG_DB?sslmode=disable`. |
| `PG_DB_OWNER` | Optional. When ToolJet starts, it creates the `PG_DB` database and the PostgreSQL extensions it needs, which takes the `CREATEDB` permission. If you can't grant that permission, set `false` and create them yourself. Default: `true`. |

### ToolJet Database {#tooljet-database}

ToolJet creates the `TOOLJET_DB` database when it starts.

| Variable | Description |
|---|---|
| `TOOLJET_DB` | Name of the ToolJet Database database, for example `tooljet_db`. |
| `TOOLJET_DB_HOST` | Its PostgreSQL host. |
| `TOOLJET_DB_USER` | Its PostgreSQL username. |
| `TOOLJET_DB_PASS` | Its PostgreSQL password. |
| `TOOLJET_DB_PORT` | Its PostgreSQL port. |

### PostgREST {#postgrest}

<Anchors ids="configuring-pgrst_db_uri" />

ToolJet uses PostgREST v12.2.0 to serve ToolJet Database as an API. To change other PostgREST settings, see the [PostgREST configuration docs](https://postgrest.org/en/stable/configuration.html#environment-variables).

| Variable | Description |
|---|---|
| `PGRST_HOST` | Where ToolJet reaches PostgREST, as `host:port`, for example `localhost:3001`. When it starts with `localhost:`, the ToolJet container starts PostgREST itself, on `PGRST_SERVER_PORT`. |
| `PGRST_SERVER_PORT` | The port PostgREST listens on. When PostgREST runs in the ToolJet container, use the port from `PGRST_HOST`, for example `3001`. |
| `PGRST_JWT_SECRET` | The JWT secret for PostgREST. Generate one with `openssl rand -hex 32`. Without it, PostgREST refuses authentication requests. |
| `PGRST_DB_URI` | The connection string for ToolJet Database, built from the values above: `postgres://TOOLJET_DB_USER:TOOLJET_DB_PASS@TOOLJET_DB_HOST:5432/TOOLJET_DB`. With Docker Compose and its built-in PostgreSQL, the host is `postgres`. URL-encode any `@`, `:`, `/` or `#` in the username or password, for example `@` as `%40`. |
| `PGRST_LOG_LEVEL` | PostgREST's log level. Use `info`. |
| `PGRST_DB_PRE_CONFIG` | Use `postgrest.pre_config`. |

</EnvGroup>

<EnvGroup id="redis-and-workflows" label="Redis and Workflows" icon="layers" summary="A shared Redis, workflow workers and workflow limits.">

## Redis and Workflows {#redis-and-workflows}

<Anchors ids="optional-configurations" />

### Redis {#redis-configuration}

Add these only when you connect ToolJet to an external Redis: when you run more than one instance, or separate workers for workflows, they need one Redis they can all share to coordinate workflow jobs. A single instance uses the Redis built into its image. We recommend Redis 7.

| Variable | Description | Default |
|---|---|---|
| `REDIS_HOST` | Required with an external Redis. Its host. | Unset |
| `REDIS_PORT` | Required with an external Redis. Its port. | Unset |
| `REDIS_USERNAME` | Redis username, for a Redis ACL user. Queues and the cache use it. | Unset |
| `REDIS_USER` | The same Redis username, for live multiplayer editing, which reads this name. Set both to the same value. | Unset |
| `REDIS_PASSWORD` | Redis password. | Unset |
| `REDIS_DB` | Redis database number. | `0` |
| `REDIS_TLS` | `true` connects to Redis over TLS. | `false` |

### Workflow Workers {#workflow-scheduling}

Containers with `WORKER=true` run workflow jobs, such as scheduled workflows. In a single container, set it on the ToolJet server. With separate worker containers, set it on each worker, and connect every container to an external Redis. For deployment examples, see the [Workflow Migration Guide](/docs/setup/workflow-temporal-to-bullmq-migration/).

| Variable | Description | Default |
|---|---|---|
| `WORKER` | `true` makes this container run workflow jobs. Leave it unset for a container that only serves HTTP. | `false` |
| `TOOLJET_WORKFLOW_CONCURRENCY` | Workflow jobs each worker runs at the same time. | `5` |

### Workflow Limits {#customizing-workflow-configuration}

| Variable | Description | Default |
|---|---|---|
| `WORKFLOW_TIMEOUT_SECONDS` | The longest a workflow run can take before it times out, in seconds. | `60` |
| `WORKFLOW_JS_MEMORY_LIMIT_MB` | Memory each `runjs` or `loop` node can use, in MB. | `20` |
| `WORKFLOW_JS_TIMEOUT_MS` | The longest each `runjs` or `loop` node can run, in milliseconds. | `100` |

</EnvGroup>

<EnvGroup id="users-and-passwords" label="Users and Passwords" icon="users" summary="Sessions, passwords, two-factor authentication and sign-ups.">

## Users and Passwords {#users-and-passwords}

### Sessions, Passwords and Sign-Ups {#sign-in-and-passwords}

<Anchors ids="user-session-expiry password-retry-limit invite-link-expiry password-expiry hide-account-setup-link restrict-signups" />

| Variable | Description | Default |
|---|---|---|
| `USER_SESSION_EXPIRY` | How long a session lasts, in minutes. For example, `120` is 2 hours. | 10 days |
| `LINK_EXPIRY_MINUTES` | How long workspace invite, password reset and email verification links stay valid, in minutes. | `1440` (24 hours) |
| `PASSWORD_RETRY_LIMIT` | Failed sign-in attempts before an account is locked. | `5` |
| `DISABLE_PASSWORD_RETRY_LIMIT` | `true` turns off the retry limit. | Unset |
| `PASSWORD_EXPIRY_DAYS` | How long a password stays valid before the user has to reset it, in days. `0` turns password expiry off. | `30` |
| `ENABLE_PASSWORD_COMPLEXITY_RULES` | `true` enforces the [stronger password rules](#configure-stronger-password-validation-rules). | `false` |
| `DISABLE_SIGNUPS` | `true` lets only invited users sign up. The sign-up page stays visible, but it doesn't work. | Unset |
| `HIDE_ACCOUNT_SETUP_LINK` | `true` hides the account setup link from admins on the manage users page. Configure SMTP, so new users get their welcome email. | Unset |

### Stronger Passwords {#configure-stronger-password-validation-rules}

By default, a password needs at least 5 characters, of any kind. With `ENABLE_PASSWORD_COMPLEXITY_RULES=true`, every password, at both the instance and the workspace level, must meet all of these rules:

| Rule | Requirement |
|-----------|-------------|
| Password length | 12-24 characters |
| Uppercase letters | A-Z |
| Lowercase letters | a-z |
| Numbers | 0-9 |
| Special characters | ! @ # $ % ^ & \* ( ) \_ + - = \{ \} [ ] : ; ” ' , . ? / \ \| |

### Two-Factor Authentication {#two-factor-authentication}

<PlanBadge type="enterprise" />

| Variable | Description | Default |
|---|---|---|
| `MFA_MASTER_SECRET` | Required for [two-factor authentication](/docs/user-management/authentication/2fa). Each user's 2FA key is derived from it. Use a long random value, for example one generated with `openssl rand -hex 32`. | Unset |

Without it, every 2FA request, whether setting up an authenticator app, entering a code at sign-in or turning 2FA off, fails with the error `MFA_MASTER_SECRET is not configured. Set it in the environment before enabling two-factor authentication.`

:::warning
Set `MFA_MASTER_SECRET` once and keep it unchanged. Each user's 2FA key is derived from this secret, so changing it invalidates every authenticator app that's already set up. Users who had 2FA turned on then need a super admin to [reset 2FA](/docs/user-management/authentication/2fa#reset-two-factor-authentication) before they can set it up again.
:::

### Bulk User Upload {#bulk-user-upload}

<PlanBadge type="enterprise" />

Limits for [bulk uploading users](/docs/user-management/onboard-users/bulk-invite-users) from a CSV file. Both must be positive numbers; any other value falls back to the default.

| Variable | Description | Default |
|---|---|---|
| `ORG_USERS_BULK_UPLOAD_MAX_FILE_SIZE_MB` | The largest CSV file, in MB. | `1` |
| `ORG_USERS_BULK_UPLOAD_MAX_ROWS` | The most user rows in one file. | `250` |

</EnvGroup>

<EnvGroup id="single-sign-on-sso" label="Single Sign-On" icon="sso" summary="Google, GitHub, OIDC, SAML and LDAP sign-in, and group sync.">

## Single Sign-On {#single-sign-on-sso}

Set up Google or GitHub sign-in from the environment, and choose who can sign in with SSO.

| Variable | Description | Default |
|---|---|---|
| `SSO_GOOGLE_OAUTH2_CLIENT_ID` | Google OAuth client ID, for Google sign-in. | Unset |
| `SSO_GIT_OAUTH2_CLIENT_ID` | GitHub OAuth client ID, for GitHub sign-in. | Unset |
| `SSO_GIT_OAUTH2_CLIENT_SECRET` | GitHub OAuth client secret. | Unset |
| `SSO_GIT_OAUTH2_HOST` | Your GitHub host, if it's self-hosted. | Unset |
| `SSO_ACCEPTED_DOMAINS` | Email domains that can sign in, comma-separated. | Unset |
| `SSO_DISABLE_SIGNUPS` | `true` lets only existing users sign in with SSO. | Unset |

### OIDC {#oidc}

<Anchors ids="configure-sso-via-environment-variables" />

Set up OIDC, SAML and LDAP sign-in from the environment. ToolJet reads these variables when it starts, and every value inside the JSON variables must be a string. Set the OIDC keys directly for the instance's OIDC provider:

| Variable | Description | Default |
|---|---|---|
| `OIDC_NAME` | The provider's name. Required. | Unset |
| `OIDC_CLIENT_ID` | The client ID. Required. | Unset |
| `OIDC_CLIENT_SECRET` | The client secret. Required unless `OIDC_GRANT_TYPE` is `pkce`. | Unset |
| `OIDC_WELL_KNOWN_URL` | The identity provider's well-known URL. Required. | Unset |
| `OIDC_GRANT_TYPE` | `authorization_code` or `pkce`. Required. | Unset |
| `OIDC_CODE_VERIFIER` | The PKCE code verifier. | Unset |
| `OIDC_CUSTOM_SCOPES` | More scopes, comma-separated. | Unset |
| `OIDC_ENABLE_GROUP_SYNC` | `true` or `false`. | Unset |
| `OIDC_CLAIM_NAME` | The claim that holds the user's groups. | Unset |
| `OIDC_GROUP_MAPPING` | A JSON object that maps identity provider groups to ToolJet groups. | Unset |
| `WORKSPACE_OIDC_CONFIG` | OIDC for workspaces: a JSON object keyed by workspace name, slug or UUID. Each value is an array with one object of OIDC keys per provider. With more than one provider, prefix each key with a provider name, for example `OIDC_OKTA_CLIENT_ID`. | Unset |

For group sync with the instance's provider in one workspace, use `OIDC_GROUP_SYNC_<WORKSPACE>_CLAIM_NAME` and `OIDC_GROUP_SYNC_<WORKSPACE>_MAPPING`, where `<WORKSPACE>` is the workspace's name in uppercase, with spaces and hyphens replaced by underscores.

```bash
WORKSPACE_OIDC_CONFIG='{"my-workspace":[{"OIDC_OKTA_NAME":"Okta","OIDC_OKTA_CLIENT_ID":"...","OIDC_OKTA_CLIENT_SECRET":"...","OIDC_OKTA_WELL_KNOWN_URL":"...","OIDC_OKTA_GRANT_TYPE":"authorization_code"},{"OIDC_AUTH0_NAME":"Auth0","OIDC_AUTH0_CLIENT_ID":"...","OIDC_AUTH0_WELL_KNOWN_URL":"...","OIDC_AUTH0_GRANT_TYPE":"pkce"}]}'
```

### SAML and LDAP {#saml-and-ldap}

| Variable | Description | Default |
|---|---|---|
| `WORKSPACE_SAML_CONFIG` | A JSON object keyed by workspace name, slug or UUID. Each value is an object of the SAML keys below. | Unset |
| `WORKSPACE_LDAP_CONFIG` | A JSON object keyed by workspace name, slug or UUID. Each value is an object of the LDAP keys below. | Unset |

You can also put SAML and LDAP keys in a workspace's `.tj_env.<workspace>` file.

| Key | Description |
|---|---|
| `SAML_NAME` | SAML: the provider's name. Required. |
| `SAML_IDP_METADATA` | SAML: the identity provider's metadata XML. Required. |
| `SAML_ENABLE_GROUP_SYNC` | SAML: `true` or `false`. |
| `SAML_GROUP_SYNC_GROUP_ATTRIBUTE` | SAML: the attribute that holds the user's groups. |
| `LDAP_NAME` | LDAP: the provider's name. Required. |
| `LDAP_HOST_NAME` | LDAP: the server's host name. Required. |
| `LDAP_PORT` | LDAP: the server's port. Required. |
| `LDAP_BASE_DN` | LDAP: the base DN. Required. |
| `LDAP_SSL` | LDAP: `true` or `false`. |
| `LDAP_SSL_CERTIFICATE` | LDAP: `Certificates` or `None`. |
| `LDAP_CLIENT_KEY` | LDAP: used when `LDAP_SSL_CERTIFICATE` is `Certificates`. |
| `LDAP_CLIENT_CERTIFICATE` | LDAP: used when `LDAP_SSL_CERTIFICATE` is `Certificates`. |
| `LDAP_SERVER_CERTIFICATE` | LDAP: used when `LDAP_SSL_CERTIFICATE` is `Certificates`. |
| `LDAP_ENABLE_GROUP_SYNC` | LDAP: `true` or `false`. |

To apply the variables, turn on **Apply configurations from environment variables** in the provider's configuration modal. For the steps, see [OIDC](/docs/user-management/sso/oidc/setup#using-environment-variables), [SAML](/docs/user-management/sso/saml/setup#using-environment-variables) or [LDAP](/docs/user-management/sso/ldap#using-environment-variables).

### OIDC with a Non-Email Identifier {#configuring-non-email-identifier-for-tooljet-oidc}

To sign users in with OIDC by an identifier other than their email, such as an employee ID, set both variables. To learn more, see [Configuring ToolJet OIDC with a non-email identifier](/docs/user-management/sso/oidc/setup#configuring-tooljet-oidc-with-non-email-identifier).

| Variable | Description | Default |
|---|---|---|
| `SSO_UNIQUE_ID_FIELD` | The field your identity provider sends that uniquely identifies each user. | Unset |
| `SSO_CUSTOM_EMAIL_DOMAIN` | The domain ToolJet uses to build a placeholder email address for each user. | Unset |

### Group Sync {#group-synchronization}

| Variable | Description | Default |
|---|---|---|
| `DISABLE_LDAP_GROUP_SYNC` | `true` skips group sync for LDAP when users sign in. | Unset |
| `DISABLE_SAML_GROUP_SYNC` | `true` skips group sync for SAML when users sign in. | Unset |

</EnvGroup>

<EnvGroup id="smtp-configuration" label="Email" icon="mail" summary="The SMTP server ToolJet sends email through.">

## Email (SMTP) {#smtp-configuration}

ToolJet sends emails through SMTP. A super admin configures SMTP under **Settings > Email protocol (SMTP)**. To read the values from the environment instead, set the variables below and turn on **Apply configuration from environment variables** there. On a new installation that already has these variables, the toggle is on by default. For the full steps, see [Setting Up Outgoing Emails (SMTP)](/docs/tj-setup/smtp-setup/configuration).

| Variable | Description |
|---|---|
| `DEFAULT_FROM_EMAIL` | The address ToolJet sends email from. |
| `SMTP_DOMAIN` | SMTP host. |
| `SMTP_PORT` | SMTP port. |
| `SMTP_USERNAME` | SMTP username. |
| `SMTP_PASSWORD` | SMTP password. |

</EnvGroup>

<EnvGroup id="tooljet-ai" label="ToolJet AI" icon="ai" summary="Your own LLM key or AI server, and the AI builder on closed networks.">

## ToolJet AI {#tooljet-ai}

<Anchors ids="ai-builder-on-closed-networks" />

| Variable | Description | Default |
|---|---|---|
| `LLM_PROVIDER` | The LLM provider whose API key ToolJet uses, for [Bring Your Own Key](/docs/setup/tooljet-ai/bring-your-own-key) or [ToolJet AI Enterprise](/docs/setup/tooljet-ai/tj-ai-enterprise): `anthropic`, `grok`, `openai`, `openrouter` or `tooljet_managed`. Read only after a super admin turns on **Apply configuration from environment variables** in **Settings → LLM key**. | Unset |
| `ANTHROPIC_API_KEY` | Your Anthropic API key, when `LLM_PROVIDER` is `anthropic`. | Unset |
| `GROK_API_KEY` | Your Grok API key, when `LLM_PROVIDER` is `grok`. | Unset |
| `OPENAI_API_KEY` | Your OpenAI API key, when `LLM_PROVIDER` is `openai`. | Unset |
| `OPENROUTER_API_KEY` | Your OpenRouter API key, when `LLM_PROVIDER` is `openrouter`. ToolJet then uses GPT-5. | Unset |
| `AI_SERVER_URL` | The address of your own AI server, for [ToolJet AI Enterprise](/docs/setup/tooljet-ai/tj-ai-enterprise). ToolJet sends every AI request on the instance to it. Set it only when you run your own AI server. | Unset |
| `ENABLE_MCP_SOCKET_RELAY` | Runs the MCP server the AI builder uses inside the ToolJet container, and relays its requests over the outbound connection to the ToolJet Managed AI Server. This lets the AI builder create and change apps when your instance can't be reached from the internet. On by default from v4.0.15 in the official image; on earlier v4 versions, set `true`. Set `false` to turn it off. See [Closed or Private Networks](/docs/setup/tooljet-ai/managed-with-self-hosted#closed-or-private-networks). | On from v4.0.15 |
| `TOOLJET_MCP_API_URL` | Where the relayed MCP server calls ToolJet's API. By default it calls ToolJet inside the container, over the loopback address, at `PORT` and `SUB_PATH`. Set it only to send those calls elsewhere, such as your public address with its subpath. See [Point the MCP Server at ToolJet Inside the Container](/docs/setup/tooljet-ai/managed-with-self-hosted#point-the-mcp-server-at-tooljet-inside-the-container). | Inside the container |

</EnvGroup>

<EnvGroup id="apps-and-releases" label="Apps and Releases" icon="apps" summary="Multiplayer editing, version reviews, embedding, language and GitSync.">

## Apps and Releases {#apps-and-releases}

### Multiplayer Editing {#multiplayer-editing}

| Variable | Description | Default |
|---|---|---|
| `ENABLE_MULTIPLAYER_EDITING` | The starting value of the **Multiplayer editing** instance setting, which lets several builders edit an app at the same time. ToolJet reads it only when it first sets up the instance. After that, change the setting from **Settings > Manage instance settings**. Multiplayer editing also needs a paid license. | `true` |

### Version Reviews {#version-reviews}

Require an approved [version review](../../development-lifecycle/release/compare-versions.md#request-a-review) before a version is released or promoted.

| Variable | Description | Default |
|---|---|---|
| `TOOLJET_VERSION_REVIEW_REQUIRED` | `release` requires an approved review to release a version. `promote` requires one to promote into production. `release,promote` or `all` requires both. With `off`, no review is required, but a version with an open, unapproved review still can't move on. | `off` |

Good to know:

- Reviews gate apps only, not workflows or modules.
- Reviews are bypassed while Git branching is on.
- Below the Pro plan, nothing waits for a review.
- A review needs exactly one approval.

### Embedding Private Apps {#embedding-private-apps}

| Variable | Description | Default |
|---|---|---|
| `ENABLE_PRIVATE_APP_EMBED` | `true` lets you embed private apps. Without it, only public apps can be embedded. | Unset |

### Default Language {#default-language}

| Variable | Description | Default |
|---|---|---|
| `LANGUAGE` | The default language, as a language code, for example `fr` for French. Not available on ToolJet Cloud. | Unset |

The supported codes are English (`en`), French (`fr`), Spanish (`es`), Italian (`it`), Indonesian (`id`), Ukrainian (`uk`), Russian (`ru`) and German (`de`).

### GitSync {#configure-gitsync-via-environment-variables}

Configure GitSync for each workspace from the environment, in either of two ways. ToolJet reads both when it starts.

| Variable | Description | Default |
|---|---|---|
| `WORKSPACE_GIT_CONFIGS` | A JSON object keyed by workspace name, slug or UUID. Each value is an object of the keys below, and every value must be a string. | Unset |

Or put the keys in a dotenv file for each workspace, named `.tj_env.<workspace>` after the workspace's name, slug or UUID, in `/app/` inside the container.

```bash
WORKSPACE_GIT_CONFIGS='{"my-workspace":{"GITHUB_URL":"https://github.com/acme-corp/internal-tools","GITHUB_BRANCH":"main","GITHUB_APP_ID":"123456","GITHUB_INSTALLATION_ID":"98765432","GITHUB_PRIVATE_KEY":"-----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----"}}'
```

| Key | Description |
|---|---|
| `GITHUB_URL` | GitHub (HTTPS): the repository's HTTPS URL. Required. |
| `GITHUB_BRANCH` | GitHub: the branch to sync with. Required. |
| `GITHUB_APP_ID` | GitHub: the GitHub App ID. Required. |
| `GITHUB_INSTALLATION_ID` | GitHub: the GitHub App's installation ID. Required. |
| `GITHUB_PRIVATE_KEY` | GitHub: the GitHub App's private key. Required. |
| `GITHUB_ENTERPRISE_URL` | GitHub: your GitHub Enterprise URL. |
| `GITHUB_ENTERPRISE_API_URL` | GitHub: your GitHub Enterprise API URL. |
| `GITLAB_URL` | GitLab: the repository's URL. Required. |
| `GITLAB_BRANCH` | GitLab: the branch to sync with. Required. |
| `GITLAB_PROJECT_ID` | GitLab: the project ID. Required. |
| `GITLAB_PROJECT_ACCESS_TOKEN` | GitLab: a project access token. |
| `GITLAB_ENTERPRISE_URL` | GitLab: your self-hosted GitLab URL. |
| `GIT_BRANCHING_ENABLED` | `true` for multi-branch mode, `false` for single-branch mode. |

To apply the variables, turn on **Apply configurations from environment variables** in the GitSync settings. For the steps, see [GitHub](/docs/development-lifecycle/gitsync/connect-to-git-repo/github-config#using-environment-variables) or [GitLab](/docs/development-lifecycle/gitsync/connect-to-git-repo/gitlab-config#using-environment-variables).

</EnvGroup>

<EnvGroup id="limits" label="Limits" icon="limits" summary="Query rate limits, import size and ToolJet Database uploads.">

## Limits {#limits}

### Data Query Runs {#rate-limiting-data-query-runs}

ToolJet limits how often a data query can run, from the query editor's **Run** or **Preview** or from a released app, to protect against a runaway loop, such as a recursive `onChange` handler or a scripted client, that could flood the connection pool and your data sources. It's on by default.

The limit applies per user and app: signed-in users are counted by user ID, and anonymous viewers of public apps by IP address. Runs from the builder and from viewers share one limit, so a runaway app can't starve other apps, or other users of the same app. Requests over the limit get an HTTP `429` response.

| Variable | Description | Default |
|---|---|---|
| `DISABLE_DATA_QUERY_RUN_THROTTLE` | `true` turns the limit off completely. | Unset |
| `DATA_QUERY_RUN_TTL` | The length of the rate-limit window, in milliseconds. | `1000` |
| `DATA_QUERY_RUN_LIMIT` | The most query runs allowed in each window, per user and app. | `50` |

:::info
Rate-limit counters are tracked per pod. In a multi-pod deployment, the effective limit is `DATA_QUERY_RUN_LIMIT` multiplied by the number of pods, until shared (Redis-backed) counter storage is added.
:::

### Import Size {#tooljet-api-import-application}

| Variable | Description | Default |
|---|---|---|
| `MAX_JSON_SIZE` | The largest JSON body the server accepts, for example when you import an application through the ToolJet API. To raise it, set a size such as `150mb`. | `50mb` |

### ToolJet Database Uploads {#tooljet-database-uploads}

| Variable | Description | Default |
|---|---|---|
| `TOOLJET_DB_BULK_UPLOAD_MAX_ROWS` | The most rows in one bulk upload to ToolJet Database. | `5000` |
| `TOOLJET_DB_BULK_UPLOAD_MAX_CSV_FILE_SIZE_MB` | The largest CSV file for a bulk upload, in MB. | `5` |

</EnvGroup>

<EnvGroup id="react-builder" label="React Builder" icon="react" summary="App isolation, security checks, code storage and the CLI.">

## React Builder {#react-builder}

These variables configure apps built in [React Builder](../../app-builder/react-builder/overview.md).

### App Isolation {#react-builder-app-isolation}

A React Builder app's code runs in a frame that the browser treats as a separate origin. It reaches ToolJet only through a message channel that the page checks, so it can't read the viewer's session, cookies or the ToolJet page, and it runs queries with the viewer's permissions. Isolation is on by default.

| Variable | Description | Default |
|---|---|---|
| `CODE_MODE_ISOLATION` | `on`: released apps, Preview, the editor canvas and version comparisons all run isolated. `viewer`: only released apps and Preview run isolated; the editor and comparisons, where admins and builders open other people's code, run on the ToolJet origin. `off`: no isolation. `viewer` and `off` are for self-hosted instances where every app builder is trusted, and log a warning at startup. Any other value means `on`, with a warning. ToolJet Cloud always runs `on`. The in-browser build always runs in its own sandboxed frame. | `on` |
| `CODE_MODE_SANDBOX_URL` | An optional second domain for the app frame. It must use `https`, must not share a site with `TOOLJET_HOST`, and must route to this server. `https://sandbox.example.com` serves the frame from that domain, and every app still runs on the browser's `null` origin. `https://*.example-usercontent.com` gives each app an origin of its own, `a<app id without dashes>.example-usercontent.com`, which needs wildcard DNS and a wildcard certificate. When unset, the frame comes from this server on the `null` origin. An invalid value is ignored with a warning in the server log. Has no effect while isolation is `off`. | Unset |
| `CODE_MODE_STRICT_BINDINGS` | Strict mode for isolated React Builder apps. Set `false` to turn it off, only for a self-hosted pilot with trusted authors. ToolJet Cloud ignores it. Visual apps are never affected. See [Isolation](../../app-builder/react-builder/runtime-api.md#isolation) for what strict mode blocks. | On whenever the app is isolated |
| `CODE_MODE_CDN_URL` | The package CDN the in-browser build fetches packages from. Point it at an address that answers directly: the build follows no redirects. | `https://esm.sh` |

The second domain serves only the frame document. Every other path on it returns 404, and it sets and reads no cookies. With a per-app domain and `ENABLE_CUSTOM_DOMAINS=true`, an app's frame accepts code only from `TOOLJET_HOST` and the custom domain of the workspace that owns the app.

:::caution
Isolation protects the viewer's session, not the data the app is given. App code still sees what its queries return, and it can send that out by opening a popup or by navigating its own frame. It isn't data-loss prevention. What an app may read and write is controlled by query permissions on the server. Popups an app opens stay sandboxed; web links in an app open in a normal new tab, with no opener and no referrer.
:::

### Security Checks {#react-builder-security-checks}

ToolJet checks every React Builder app version before release. See [App Security](../../app-builder/react-builder/security.md) and, for the rules an admin sets, [Security Policy](../../app-builder/react-builder/security-policy.md).

| Variable | Description | Default |
|---|---|---|
| `TOOLJET_APP_SCANNER_BIN` | Path to the security scanner's `tj-app-scan.js`. Set it when the scanner isn't installed next to the server. Without a scanner, server-side checks fail and React Builder versions can't pass the release gate. | Found next to the server |
| `TOOLJET_APP_SCAN_OFFLINE` | `true` makes the scanner contact no network. Checks that need the network report as not run. | `false` |
| `TOOLJET_APP_SCAN_OSV_URL` | A mirror of the OSV vulnerability database. | `https://api.osv.dev` |
| `TOOLJET_APP_SCAN_REGISTRY_URL` | A mirror of the npm registry. Lockfiles that resolve from it are also allowed. | `https://registry.npmjs.org` |
| `TOOLJET_APP_SCAN_RETIRE_URL` | A mirror of the retire.js vulnerability repository. | The retire.js repository on GitHub |
| `TOOLJET_APP_SCAN_SOCKET_TOKEN` | A Socket.dev API token. Turns on the **Supply-chain alerts (Socket)** check. | Unset |
| `TOOLJET_APP_SCAN_NETWORK_TIMEOUT_MS` | Timeout for each network request the scanner makes, in milliseconds. The scanner retries twice after a timeout, so a request can take up to about three times this value. | `20000` |
| `TOOLJET_APP_SCAN_AUTO_DELAY_MS` | How long to wait after a code change before checking it automatically, in milliseconds. `0` falls back to `3000`, so the delay can't be turned off. | `3000` |
| `TOOLJET_APP_SCAN_MAX_CONCURRENT` | Automatic checks that run at once on each server instance. | `4` |
| `TOOLJET_APP_SCAN_MAX_CONCURRENT_PER_WORKSPACE` | Automatic checks that run at once for each workspace. | `2` |
| `TOOLJET_APP_SCAN_RECHECK_MINUTES` | Re-check released versions' packages for new advisories every this many minutes (minimum 5). | Off |

### Code Storage and Packages {#react-builder-code-storage-and-packages}

| Variable | Description | Default |
|---|---|---|
| `TOOLJET_CODE_SOURCE_REVISIONS_KEEP` | Code revisions kept for each app version. Older revisions leave App history and can't be restored. `0` keeps all. | `500` |
| `TOOLJET_CODE_BUILDS_KEEP` | Saved builds kept for each React Builder app, in addition to every build a version uses. `0` keeps all. | `50` |
| `TOOLJET_CODE_NPM_REGISTRIES` | Extra npm registries, comma-separated, that a React Builder project's lockfile may resolve packages from. These are always allowed: `registry.npmjs.org`, `registry.yarnpkg.com`, the registry set in `npm_config_registry`, and `TOOLJET_APP_SCAN_REGISTRY_URL`. On an air-gapped instance, list your internal registries here. | Unset |

### ToolJet CLI {#tooljet-cli}

Browser sign-in for the CLI (`tooljet auth login`) needs [Redis](#redis-configuration).

| Variable | Description | Default |
|---|---|---|
| `TOOLJET_CLI_TOKEN_DAYS` | How long a personal access token created by `tooljet auth login` lasts, in days. Values above `90` are capped at `90`, and an invalid value falls back to `30`. | `30` |
| `TOOLJET_CLI_TARBALL` | Path to the CLI package the server offers at `/api/code-mode/cli/tooljet-cli.tgz`. | The package built into the image |
| `TOOLJET_SDK_TARBALL` | Path to the component SDK package the server offers at `/api/code-mode/cli/custom-component-sdk.tgz`. Production images don't include the SDK, so set this to offer it. | Unset |

</EnvGroup>

<EnvGroup id="third-party-integrations" label="Integrations" icon="plug" summary="Slack, Google services and Google Maps.">

## Integrations {#third-party-integrations}

### Slack {#slack}

To use Slack as a data source, create a Slack app and set:

| Variable | Description | Default |
|---|---|---|
| `SLACK_CLIENT_ID` | Your Slack app's client ID. | Unset |
| `SLACK_CLIENT_SECRET` | Your Slack app's client secret. | Unset |

### Google OAuth {#google-oauth}

To connect ToolJet to Google services such as Google Sheets, create OAuth credentials in Google Cloud Console and set:

| Variable | Description | Default |
|---|---|---|
| `GOOGLE_CLIENT_ID` | Google OAuth client ID. | Unset |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret. | Unset |

### Google Maps {#google-maps-api}

To use the Map component, create a Google Maps API key and set:

| Variable | Description | Default |
|---|---|---|
| `GOOGLE_MAPS_API_KEY` | Your Google Maps API key. | Unset |

</EnvGroup>

<EnvGroup id="instance-and-network" label="Instance and Network" icon="network" summary="The license key, proxy, subpath, certificates and assets.">

## Instance and Network {#instance-and-network}

<Anchors ids="additional-configurations" />

### License Key {#configure-license-key-via-environment-variable}

Set the license key in the environment, so you don't have to enter it in the UI on every new instance.

| Variable | Description | Default |
|---|---|---|
| `TJ_LICENSE` | Your ToolJet license key. | Unset |

To apply it, turn on **Apply configuration from environment variable** in the license key tab of **Settings**. For the steps, see [Updating License Key](/docs/tj-setup/licensing/self-hosted#using-environment-variables).

### Network and Assets {#network-and-assets}

<Anchors ids="custom-ca-certificate rest-api-cookie-forwarding asset-path" />

| Variable | Description | Default |
|---|---|---|
| `TOOLJET_HTTP_PROXY` | The HTTP proxy ToolJet sends its outgoing HTTP and HTTPS requests through, such as `http://proxy.example.com:8080`. See [Connecting via HTTP proxy](/docs/setup/http-proxy). | Unset |
| `GLOBAL_AGENT_NO_PROXY` | Hosts ToolJet reaches directly instead of through the proxy, comma-separated. | Unset |
| `SUB_PATH` | The path ToolJet is served at, such as `/apps/tooljet/`, when it runs on a subpath of your domain. It must start and end with `/`. See [Deploying ToolJet on a Subpath](/docs/setup/tooljet-subpath). | Unset |
| `NODE_EXTRA_CA_CERTS` | Absolute path to a PEM file of CA certificates, so ToolJet can connect to HTTPS endpoints with self-signed certificates. The file can hold several certificates, for example `/path/to/cert.pem`. To connect to Amazon RDS over SSL, set it to `/home/appuser/certs/global-bundle.pem`, the RDS certificate bundle the image includes and refreshes each time it starts. | Unset |
| `FORWARD_RESTAPI_COOKIES` | `true` forwards cookies with REST API requests. Self-hosted only. | Unset |
| `ASSET_PATH` | Where the browser loads ToolJet's frontend assets from, when they're served from elsewhere, such as a CDN. An absolute URL, or a path relative to the main HTML file, for example `https://app.tooljet.com/`. | Unset |

</EnvGroup>

<EnvGroup id="monitoring-and-logs" label="Monitoring and Logs" icon="activity" summary="OpenTelemetry, Sentry, audit logs and telemetry.">

## Monitoring and Logs {#monitoring-and-logs}

### OpenTelemetry {#observability}

ToolJet supports OpenTelemetry (OTEL) for monitoring application performance, query runs and system health. For setup steps, the metrics ToolJet reports and Grafana dashboards, see [OpenTelemetry Observability](/docs/tj-setup/observability/observability-otel).

| Variable | Description | Default |
|---|---|---|
| `ENABLE_OTEL` | `true` turns on OpenTelemetry metrics collection. | `false` |
| `OTEL_EXPORTER_OTLP_TRACES` | The OTLP traces endpoint. | `http://localhost:4318/v1/traces` |
| `OTEL_EXPORTER_OTLP_METRICS` | The OTLP metrics endpoint. | `http://localhost:4318/v1/metrics` |
| `OTEL_SERVICE_NAME` | The service name for the metrics. | `tooljet` |
| `OTEL_EXPORTER_OTLP_HEADERS` | Headers for authenticating with the OTLP endpoint, as `key1=value1,key2=value2`. | Unset |
| `OTEL_LOG_LEVEL` | OpenTelemetry's own log level. Use `debug` for detailed logs. | Unset |
| `OTEL_ACTIVE_USER_WINDOW_MINUTES` | The activity window for counting concurrent users, in minutes. | `5` |
| `OTEL_MAX_TRACKED_USERS` | The most users and sessions tracked. | `10000` |
| `OTEL_INCLUDE_QUERY_TEXT` | `true` includes the query text in metrics. Use it only for debugging: see the warning below. | `false` |

:::warning High Cardinality
Only enable `OTEL_INCLUDE_QUERY_TEXT=true` for debugging. This creates high cardinality metrics that can impact Prometheus performance. Use an OTEL Collector to filter this label in production.
:::

### Sentry {#application-monitoring-apm}

| Variable | Description | Default |
|---|---|---|
| `APM_VENDOR` | Set `sentry` to send errors to Sentry. | Unset |
| `SENTRY_DNS` | Your Sentry project's DSN. | Unset |
| `SENTRY_DEBUG` | `true` turns on Sentry's debug mode. | Unset |

### Logs and Telemetry {#logs-and-telemetry}

<Anchors ids="log-file-path security--authentication" />

| Variable | Description | Default |
|---|---|---|
| `LOG_FILE_PATH` | Where ToolJet writes audit logs, for example `tooljet/log/tooljet-audit.log`. | Unset |
| `DISABLE_TOOLJET_TELEMETRY` | `true` stops ToolJet sending its user count, which it otherwise does every 24 hours. | Unset |

</EnvGroup>

</EnvExplorer>
