---
id: openshift
title: Deploying ToolJet on Openshift
slug: /setup/openshift/
sidebar_label: Openshift
---

import { PlatformMap, SetupBuilder, Workers, Steps } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

OpenShift runs ToolJet in one of your projects, with a Route that gives it an address and handles HTTPS at the router. The ToolJet image works with OpenShift's default security: it runs under whatever user ID OpenShift assigns.

<PlatformMap platform="openshift" />

## Before You Begin {#before-you-begin}

- **An OpenShift project**, and the `oc` CLI or the web console. The ToolJet pod needs 1 vCPU and 4 GB of memory. See [System Requirements](/docs/setup/system-requirements).
- **A PostgreSQL 16 database** the project can reach. Its user needs permission to create databases, because ToolJet creates its two databases the first time it starts.
- **Outbound access to ToolJet's AI domains**, to use ToolJet AI. See [Whitelisting Network Access](/docs/setup/tooljet-ai/managed-with-self-hosted#whitelisting-network-access).

## Deploy ToolJet {#deploying-tooljet}

<Anchors ids="1-configure-required-environment-variables application-configuration database-1-application-database-pg_db database-2-tooljet-database-tooljet_db postgrest-configuration-required" />

### 1. Create the Manifests {#create-the-manifests}

Enter your address and database. You get three files:

- `tooljet-secret.yaml` holds ToolJet's settings in a Secret named `tooljet-server`.
- `tooljet.yaml` runs one ToolJet pod and a Service for it.
- `route.yaml` gives ToolJet its address. If you leave out `host`, OpenShift picks a host name under your cluster's apps domain; then set `TOOLJET_HOST` to it.

<SetupBuilder platform="openshift" />

For other settings, add variables from [Environment Variables](/docs/setup/env-vars) under `stringData`. If ToolJet connects to HTTPS services with self-signed certificates, mount the certificates from a Secret, and set [`NODE_EXTRA_CA_CERTS`](/docs/setup/env-vars#NODE_EXTRA_CA_CERTS) to the file.

### 2. Apply Them {#apply-the-manifests}

With the CLI:

```bash
oc apply -f tooljet-secret.yaml -f tooljet.yaml -f route.yaml
oc logs -f deployment/tooljet
```

Or, in the web console, click **+Add** and choose **Import YAML**. Paste the three files, with `---` on a line between them, and click **Create**.

<img className="screenshot-full img-full" src="/img/setup/openshift/online-yaml-editor.png" alt="Importing YAML in the OpenShift web console" />

When the log says `TOOLJET APPLICATION STARTED SUCCESSFULLY`, open your address and create the first admin account.

## Workflows and More Pods {#workflows}

<Anchors ids="enabling-workflow-scheduling deploying-redis-for-workflows" />

Workflow schedules, and ToolJet's other background jobs, run only in pods with `WORKER=true`. One pod can run them itself, with the Redis built into its image. To run two or more pods, or separate workers, connect them all to one shared Redis, so they can coordinate the jobs.

<Workers platform="openshift" />

Moving from Temporal-based workflows? See the [Workflow Migration Guide](/docs/setup/workflow-temporal-to-bullmq-migration/).

## Upgrading to the Latest LTS Version {#upgrading-to-the-latest-lts-version}

<Anchors ids="prerequisites-for-upgrading" />

<Steps items={[
  ['Back up', 'Back up both databases, so you can go back if you need to.'],
  ['Change the image', 'Set the ToolJet image to the version you want.'],
  ['Roll it out', 'OpenShift replaces the pod, and ToolJet updates its databases when it starts.'],
]} />

Pick the version from [Deployment Version](/docs/setup/choose-your-tooljet):

```bash
oc set image deployment/tooljet tooljet=tooljet/tooljet:v4.x.x-lts
oc rollout status deployment/tooljet
```

If you keep `ee-lts-latest`, run `oc rollout restart deployment/tooljet` instead, and it pulls the newest LTS version.

:::warning
- **Coming from ToolJet 3?** Read the [v4 Migration Guide](/docs/setup/upgrade-to-v4/) first, for the breaking changes.
- **On a version earlier than v2.23.0-ee2.10.2?** Upgrade to v2.23.0-ee2.10.2 first.
:::
