---
id: docker
title: Deploying ToolJet using Docker Compose
slug: /setup/docker/
sidebar_label: Docker
---

import { PlatformMap, SetupBuilder, Workers, Steps } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

Docker Compose is the quickest way to run ToolJet on a server of your own. You need one Linux server and two files, and ToolJet runs in a container, with PostgreSQL in a second container next to it. If you already run a managed PostgreSQL, such as Amazon RDS or Cloud SQL, ToolJet can use that instead.

Just want to see ToolJet on your own computer first? [Try ToolJet](/docs/setup/try-tooljet/) runs it with a single command.

<PlatformMap platform="docker" />

## Before You Begin {#before-you-begin}

<Anchors ids="installing-docker-and-docker-compose provisioning-vms-with-terraform-optional" />

- **A Linux server** with Docker Engine and the Docker Compose plugin. For its size, see [System Requirements](/docs/setup/system-requirements). To install Docker, follow [Docker's installation guide](https://docs.docker.com/engine/install/).
- **A domain name**, if you want people to open ToolJet at an address such as `https://tooljet.example.com`. You can also use the server's IP address.
- **Your own PostgreSQL 16**, only if you don't want PostgreSQL in Compose. Its user needs permission to create databases, because ToolJet creates its two databases the first time it starts. If it can't have that permission, see [`PG_DB_OWNER`](/docs/setup/env-vars#PG_DB_OWNER).
- **Outbound access to ToolJet's AI domains**, to use ToolJet AI. See [Whitelisting Network Access](/docs/setup/tooljet-ai/managed-with-self-hosted#whitelisting-network-access).

:::tip Don't have a server yet?
ToolJet's Terraform scripts create a virtual machine with Docker installed on [AWS EC2](https://github.com/ToolJet/ToolJet/tree/develop/terraform/EC2), [Azure](https://github.com/ToolJet/ToolJet/tree/develop/terraform/Azure_VM) or [Google Cloud](https://github.com/ToolJet/ToolJet/tree/develop/terraform/GCP).
:::

## Deploy ToolJet {#deployment-options}

<Anchors ids="1-download-our-production-docker-compose-file-into-the-server 2-create-env-file-in-the-current-directory-where-the-docker-composeyaml-file-is-downloaded-as-in-step-1" />

### 1. Create the Files {#create-the-files}

Choose where your database runs, and enter the address people will open ToolJet at. For PostgreSQL in Compose, also type the password you want for it. You get both files ToolJet needs: `docker-compose.yaml`, which describes the containers, and `.env`, which holds ToolJet's settings.

<SetupBuilder platform="docker" />

On the server, make a folder for ToolJet and save both files in it:

```bash
mkdir tooljet && cd tooljet
nano docker-compose.yaml   # paste the Compose file and save
nano .env                  # paste the .env file and save
chmod 600 .env             # only you can read the keys
```

### 2. Start ToolJet {#start-tooljet}

<Anchors ids="3-to-start-the-docker-container-use-the-following-command" />

```bash
docker compose up -d
```

Docker downloads the images and starts the containers. The first start takes a few minutes, while ToolJet creates its databases and sets them up. To follow along, watch the log:

```bash
docker compose logs -f tooljet
```

When the log says `TOOLJET APPLICATION STARTED SUCCESSFULLY`, open your address in a browser and create the first admin account.

:::info
If your user isn't in the `docker` group, put `sudo` in front of each command, or [let your user run Docker](https://docs.docker.com/engine/install/linux-postinstall/).
:::

### 3. Point Your Address at the Server {#set-up-your-address}

<Anchors ids="4-tooljet_host-environment-variable-can-either-be-the-public-ipv4-address-of-your-server-or-a-custom-domain-that-you-want-to-use-which-can-be-modified-in-the-env-file" />

`TOOLJET_HOST` must be exactly the address people type, starting with `http://` or `https://`.

- **With a domain**, add a DNS `A` record that points it at the server's IP address.
- **For HTTPS**, put a reverse proxy or load balancer that handles TLS in front of ToolJet, such as nginx, Caddy or your cloud's load balancer. The Compose file serves plain HTTP on port 80.
- **With only an IP address**, use `http://`, for example `TOOLJET_HOST=http://203.0.113.10`.

For everything else, such as email or single sign-on, add variables from [Environment Variables](/docs/setup/env-vars) to `.env`, then run `docker compose up -d` again. If ToolJet connects to HTTPS services with self-signed certificates, set [`NODE_EXTRA_CA_CERTS`](/docs/setup/env-vars#NODE_EXTRA_CA_CERTS) to a file of their certificates.

## Back Up and Restore {#docker-backup-only-for-in-built-postgresql}

With PostgreSQL in Compose, your data is in the `postgres_data` folder. To back it up, save the database roles and both databases to files, from the folder with `docker-compose.yaml`:

```bash
docker compose exec -T postgres pg_dumpall -U postgres --roles-only > roles.sql
docker compose exec -T postgres pg_dump -U postgres -Fc tooljet_production > tooljet_production.dump
docker compose exec -T postgres pg_dump -U postgres -Fc tooljet_db > tooljet_db.dump
```

To restore, stop ToolJet, load the files, and start it again:

```bash
docker compose stop tooljet
docker compose exec -T postgres psql -U postgres < roles.sql
docker compose exec -T postgres pg_restore -U postgres --clean --if-exists --create -d postgres < tooljet_production.dump
docker compose exec -T postgres pg_restore -U postgres --clean --if-exists --create -d postgres < tooljet_db.dump
docker compose start tooljet
```

`psql` reports that the roles that already exist, such as `postgres`, can't be created again. That's expected. With your own PostgreSQL, back it up with your provider's tools instead.

## Workflows and Background Jobs {#workflows}

<Anchors ids="enabling-workflow-scheduling running-multiple-workers-with-external-redis" />

Workflow schedules, and ToolJet's other background jobs, run only in containers with `WORKER=true`. Run them in the ToolJet container, or move them to workers of their own when you have many workflows to run.

<Workers platform="docker" />

Moving from Temporal-based workflows? See the [Workflow Migration Guide](/docs/setup/workflow-temporal-to-bullmq-migration/).

## Upgrading to the Latest LTS Version {#upgrading-to-the-latest-lts-version}

<Anchors ids="prerequisites-for-upgrading upgrade-steps" />

<Steps items={[
  ['Back up', 'Save both databases, as in Back Up and Restore, so you can go back if you need to.'],
  ['Choose the version', 'Set the ToolJet image in docker-compose.yaml to the version you want.'],
  ['Restart', 'Download the new image and re-create the containers.'],
]} />

The image tag decides your version. `ee-lts-latest` always means the newest LTS version. To decide yourself when to upgrade, use a version tag from [Deployment Version](/docs/setup/choose-your-tooljet) instead:

```yaml
services:
  tooljet:
    image: tooljet/tooljet:v4.x.x-lts   # the version you're upgrading to
```

Then, from the folder with `docker-compose.yaml`:

```bash
docker compose pull
docker compose up -d
```

Docker keeps your volumes and data, and ToolJet updates its databases when it starts.

:::warning
- **Change only the ToolJet image.** If your Compose file runs an older PostgreSQL, such as `postgres:13`, keep it as it is: PostgreSQL 16 can't open its data folder. To move to PostgreSQL 16, [back up](#docker-backup-only-for-in-built-postgresql) with the old image, then start `postgres:16` with an empty `postgres_data` folder and restore.
- **Coming from ToolJet 3?** Read the [v4 Migration Guide](/docs/setup/upgrade-to-v4/) first, for the breaking changes.
- **On a version earlier than v2.23.0-ee2.10.2?** Upgrade to v2.23.0-ee2.10.2 first.
:::
