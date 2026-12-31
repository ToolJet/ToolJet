---
id: azure-container
title: Deploying ToolJet on Azure Container Apps
slug: /setup/azure-container/
sidebar_label: Azure Container Apps
---

import { PlatformMap, SetupBuilder, Workers, Steps } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

Azure Container Apps runs ToolJet for you, with no servers to manage. One container app holds two containers, ToolJet and PostgREST, and Azure Database for PostgreSQL holds your data, all in one virtual network.

<PlatformMap platform="azure-container" />

## Before You Begin {#before-you-begin}

- **An Azure Database for PostgreSQL flexible server, on PostgreSQL 16**, in the virtual network the app will use. Its user needs permission to create databases, because ToolJet creates its two databases the first time it starts. For its size, see [System Requirements](/docs/setup/system-requirements).
- **Outbound access to ToolJet's AI domains**, to use ToolJet AI. See [Whitelisting Network Access](/docs/setup/tooljet-ai/managed-with-self-hosted#whitelisting-network-access).

## Deploy ToolJet {#deploying-tooljet-application}

1. In the [Azure portal](https://portal.azure.com), open **Container Apps** and click **Create container app**.
   <img className="screenshot-full img-full" src="/img/setup/azure-container/step1.png" alt="Creating a container app in Azure" />
2. Choose your subscription, name the app, and click **Create new environment** under **Container Apps environment**.
   <img className="screenshot-full img-m" src="/img/setup/azure-container/step2.png" alt="The container app's basics" />
3. Set up the environment's basics.
   <img className="screenshot-full img-l" src="/img/setup/azure-container/step3-1.png" alt="The Container Apps environment's basics" />
4. On the **Networking** tab, choose the virtual network your PostgreSQL server is in. You can keep the defaults for workload profiles and monitoring.
   <img className="screenshot-full img-full" src="/img/setup/azure-container/step3-2.png" alt="The Container Apps environment's networking" />
5. Click **Create**.
6. Back in **Create Container App**, clear **Use quickstart image**, so you can choose the image yourself. Set the image to `tooljet/tooljet:ee-lts-latest`, and enter `npm, run, start:prod` in **Arguments override**.
   <img className="screenshot-full img-m" src="/img/setup/azure-container/step3-v2.png" alt="The container settings" />
7. Under **Environment variables**, add ToolJet's variables. Enter your address and database here; the second block is for the PostgREST container you add in a moment.

   <SetupBuilder platform="azure-container" />

   If you don't use your own domain, set `TOOLJET_HOST` to the address Azure gives the app, which you see after it's created.
   <img className="screenshot-full img-full" src="/img/setup/azure-container/step4-v2.png" alt="ToolJet's environment variables" />
8. On the **Ingress** tab, turn on ingress and set the target port to `3000`. Change the other security settings to suit you.
   <img className="screenshot-full img-full" src="/img/setup/azure-container/step4.png" alt="Ingress settings with target port 3000" />
9. On **Review + create**, wait for the checks to pass, then create the app.
   <img className="screenshot-full img-l" src="/img/setup/azure-container/step5a-v2.png" alt="Review and create" />
10. When the app is deployed, check its status under **Revisions**.
    <img className="screenshot-full img-full" src="/img/setup/azure-container/step6.png" alt="The app's revisions" />
11. Under **Scale**, set the minimum and maximum replicas to `1`. Each replica has its own built-in Redis, so more than one replica needs a shared Redis first, as in [Workflows and More Replicas](#workflows).

## Add the PostgREST Container {#deploying-postgrest-container}

<Anchors ids="format" />

PostgREST serves ToolJet Database, where you build tables inside ToolJet. On Container Apps it runs as a second container in the same app, and ToolJet reaches it at `127.0.0.1:3002`. Without it, ToolJet Database requests fail with `ECONNREFUSED`.

1. In the app, create a new container.
   <img className="screenshot-full img-full" src="/img/setup/azure-container/step10a.png" alt="Adding a container to the app" />
2. Use the image `postgrest/postgrest:v12.2.0`.
   <img className="screenshot-full img-full" src="/img/setup/azure-container/step10b.png" alt="The PostgREST container's image" />
3. Add the variables from the **PostgREST container** block above. `PGRST_JWT_SECRET` must be the same in both containers.

When the new revision is running, open the address shown on the app's **Overview** and create the first admin account.

## Workflows and More Replicas {#workflows}

<Anchors ids="tooljet-database enabling-workflow-scheduling" />

Workflow schedules, and ToolJet's other background jobs, run only in containers with `WORKER=true`. One replica can run them itself, with the Redis built into its image. To run two or more replicas, or separate workers, connect them all to one shared Redis, so they can coordinate the jobs.

<Workers platform="azure-container" />

Moving from Temporal-based workflows? See the [Workflow Migration Guide](/docs/setup/workflow-temporal-to-bullmq-migration/). For other settings, see [Environment Variables](/docs/setup/env-vars).

## Upgrading to the Latest LTS Version {#upgrading-to-the-latest-lts-version}

<Anchors ids="prerequisites-for-upgrading" />

<Steps items={[
  ['Back up', 'Back up your PostgreSQL server, so you can go back if you need to.'],
  ['New revision', 'Choose Edit and deploy, and change the ToolJet image tag.'],
  ['Deploy', 'Container Apps starts a new revision with the new version.'],
]} />

Pick the image tag from [Deployment Version](/docs/setup/choose-your-tooljet), for example `tooljet/tooljet:v4.x.x-lts`. ToolJet updates its databases when the new revision starts.

:::warning
- **Coming from ToolJet 3?** Read the [v4 Migration Guide](/docs/setup/upgrade-to-v4/) first, for the breaking changes. Since ToolJet 3, ToolJet Database and its PostgREST container are required.
- **On a version earlier than v2.23.0-ee2.10.2?** Upgrade to v2.23.0-ee2.10.2 first.
:::
