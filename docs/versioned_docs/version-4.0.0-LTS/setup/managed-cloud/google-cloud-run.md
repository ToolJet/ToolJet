---
id: google-cloud-run
title: Deploying ToolJet on Google Cloud Run
slug: /setup/google-cloud-run/
sidebar_label: Google Cloud Run
---

import { PlatformMap, SetupBuilder, Workers, Steps } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

Google Cloud Run runs the ToolJet container for you, with no servers to manage, and gives it an HTTPS address. Cloud SQL for PostgreSQL holds your data. You create one Cloud Run service, give it ToolJet's settings, and connect it to your database.

<PlatformMap platform="google-cloud-run" />

## Before You Begin {#before-you-begin}

- **A Cloud SQL for PostgreSQL 16 instance with a private IP address**, in a VPC network the service can reach. Its user needs permission to create databases, because ToolJet creates its two databases the first time it starts. For its size, see [System Requirements](/docs/setup/system-requirements).
- **Outbound access to ToolJet's AI domains**, to use ToolJet AI. See [Whitelisting Network Access](/docs/setup/tooljet-ai/managed-with-self-hosted#whitelisting-network-access).

## Deploy ToolJet {#deploying-tooljet-application}

<Anchors ids="application-configuration database-1-application-database-pg_db database-2-internal-database-tooljet_db postgrest-configuration-required" />

1. **Create a service.** In Cloud Run, create a service that deploys one revision from the container image `tooljet/tooljet:ee-lts-latest`.
   <img className="screenshot-full img-m" src="/img/cloud-run/google-cloud-run-setup-V3.png" alt="Creating a Cloud Run service from the ToolJet image" />
2. **Choose how it runs.**
   - Under **CPU allocation and pricing**, choose **CPU is always allocated**, so workflow schedules and background jobs keep running between requests.
   - Under **Service scaling**, set the minimum number of instances to `1`, and the maximum to `1` too. Each instance has its own built-in Redis, so more than one instance needs a shared Redis first, as in [Workflows and More Instances](#workflows).
   - Under **Ingress control**, choose **All**, so people can reach ToolJet from the internet. You can tighten this later.
   <!-- TODO screenshot: recapture with CPU always allocated -->
   <img className="screenshot-full img-l" src="/img/cloud-run/ingress-auth-V3.png" alt="CPU allocation, scaling and ingress for the service" />
3. **Set up the container.** Set the container port to `3000`. Leave **Container command** empty, and enter `npm`, `run` and `start:prod` as **Container arguments**. Give it **1** CPU and **4 GiB** of memory.

   Leaving the command empty lets the image's own entrypoint run. It starts PostgREST and Redis and sets up the databases, before it starts ToolJet.
   <!-- TODO screenshot: recapture with 4 GiB of memory -->
   <img className="screenshot-full img-m screenshot-cropped" src="/img/cloud-run/port-and-capacity-postgrest-v2-cropped.png" alt="Container port, arguments and resources" />
4. **Add the variables.** Enter your address and your Cloud SQL instance's private IP address, then add these under **Variables & Secrets**. You can keep the keys and passwords in [Secret Manager](https://cloud.google.com/run/docs/configuring/services/secrets).

   <SetupBuilder platform="google-cloud-run" />

   :::tip
   Don't know your address yet? Deploy once, then set `TOOLJET_HOST` to the URL Cloud Run gives the service, and deploy again.
   :::
5. **Connect to your VPC.** Under **Networking**, connect the service to the VPC network of your Cloud SQL instance, for outbound traffic, so it can reach the instance's private IP address. See [Connect from Cloud Run](https://cloud.google.com/sql/docs/postgres/connect-run).
   <!-- TODO screenshot: the Networking tab, with the service connected to a VPC network for outbound traffic -->
   <!-- TODO verify: Cloud SQL socket paths (/cloudsql/...) as PG_HOST don't work in v4.0.18: the entrypoint's wait-for-it check splits the host on ":" and exits after 300 seconds -->
6. **Create the service.** When it's live, open its URL and create the first admin account. To let anyone open it, see [Allowing public access](https://cloud.google.com/run/docs/securing/managing-access).

ToolJet Database, where you build tables inside ToolJet, uses the `TOOLJET_DB` database. [Learn more about ToolJet Database](/docs/tooljet-db/tooljet-database).

## Workflows and More Instances {#workflows}

<Anchors ids="enabling-workflow-scheduling" />

Workflow schedules, and ToolJet's other background jobs, run only in instances with `WORKER=true`. One instance can run them itself, with the Redis built into its image. To run two or more instances, or separate workers, connect them all to one shared Redis, so they can coordinate the jobs.

<Workers platform="google-cloud-run" />

Moving from Temporal-based workflows? See the [Workflow Migration Guide](/docs/setup/workflow-temporal-to-bullmq-migration/). For other settings, see [Environment Variables](/docs/setup/env-vars).

## Upgrading to the Latest LTS Version {#upgrading-to-the-latest-lts-version}

<Anchors ids="prerequisites-for-upgrading" />

<Steps items={[
  ['Back up', 'Back up your Cloud SQL instance, so you can go back if you need to.'],
  ['New revision', 'Choose Edit and deploy new revision, and change the image tag.'],
  ['Deploy', 'Cloud Run switches to the new revision once it starts.'],
]} />

Pick the image tag from [Deployment Version](/docs/setup/choose-your-tooljet), for example `tooljet/tooljet:v4.x.x-lts`. ToolJet updates its databases when the new revision starts.

:::warning
- **Coming from ToolJet 3?** Read the [v4 Migration Guide](/docs/setup/upgrade-to-v4/) first, for the breaking changes.
- **On a version earlier than v2.23.0-ee2.10.2?** Upgrade to v2.23.0-ee2.10.2 first.
:::
