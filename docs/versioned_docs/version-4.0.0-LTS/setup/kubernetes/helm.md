---
id: helm
title: Deploying ToolJet with Helm Chart
slug: /setup/helm/
sidebar_label: Helm
---

import { PlatformMap, HelmBuilder, Steps } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

The ToolJet Helm chart installs ToolJet in your Kubernetes cluster with one command. It runs the ToolJet server, a worker for workflows and PostgREST, and it can run PostgreSQL and Redis for you too. You write one file, `values.yaml`, with your keys and settings, and Helm does the rest.

<PlatformMap platform="helm" />

## Before You Begin {#before-you-begin}

- **A Kubernetes cluster** you can reach with `kubectl`, and [Helm 3](https://helm.sh/docs/intro/install/). The ToolJet and worker pods ask for 2 vCPUs and 3 GB of memory each by default.
- **Your own PostgreSQL 16**, for production. The chart's built-in PostgreSQL is handy for trying ToolJet. Your database's user needs permission to create databases, because ToolJet creates its two databases the first time it starts.
- **Outbound access to ToolJet's AI domains**, to use ToolJet AI. See [Whitelisting Network Access](/docs/setup/tooljet-ai/managed-with-self-hosted#whitelisting-network-access).

## Install ToolJet {#installation}

<Anchors ids="from-helm-repo tooljet-database redis-configuration" />

### 1. Create values.yaml {#create-values}

The chart won't install without three keys: `lockbox_key`, `secret_key_base` and `PGRST_JWT_SECRET`. Enter your address, choose your database, and type the passwords you want for the chart's PostgreSQL and Redis. You get a `values.yaml` with all three keys filled in.

<HelmBuilder />

For other settings, such as email or single sign-on, add variables from [Environment Variables](/docs/setup/env-vars) under `env`. The chart puts them in the `tooljet-server` Secret, which the ToolJet and worker pods read.

### 2. Install the Chart {#install-the-chart}

```bash
helm repo add tooljet https://tooljet.github.io/helm-charts
helm repo update
helm install tooljet tooljet/tooljet -f values.yaml
```

Keep the release name `tooljet`. With the chart's PostgreSQL, the database's address in `values.yaml`, `tooljet-postgresql`, comes from it.

### 3. Open ToolJet {#open-tooljet}

The first start takes a few minutes, while ToolJet sets up its databases. Follow along with its log:

```bash
kubectl logs -f deployment/tooljet
```

When the log says `TOOLJET APPLICATION STARTED SUCCESSFULLY`, ToolJet is running behind a `ClusterIP` Service named `tooljet`, on port 80. Send your domain to it with your ingress controller or a load balancer, as in the [Kubernetes guide](/docs/setup/kubernetes#create-the-manifests), then open your address and create the first admin account.

### From the Source {#from-the-source}

To install from a copy of the chart instead, clone [ToolJet/helm-charts](https://github.com/ToolJet/helm-charts), then from its `charts/tooljet` folder:

```bash
helm dependency update
helm install tooljet . -f values.yaml
```

## Workflows and More Pods {#workflows}

<Anchors ids="enabling-workflow-scheduling configuring-multiple-workers-with-external-redis architecture redis-configuration-requirements redis-environment-variables-optional" />

The chart always runs a worker Deployment, `tooljet-worker-deployment`, next to ToolJet. Both have `WORKER=true`, so both run workflow jobs, and `apps.tooljet.replicaCount` sets how many pods each one has.

Keep the chart's Redis turned on, as `values.yaml` does above, so all these pods share one Redis. Without it, each pod uses its own built-in Redis, and each one runs the workflow schedules, so scheduled workflows can run more than once. The `values.yaml` above gives the chart's Redis a volume for its data, and sets `maxmemory-policy` to `noeviction`, so no workflow jobs are lost.

To run more pods, or more workflow jobs at once in each pod:

```yaml
apps:
  tooljet:
    replicaCount: 2   # pods in the ToolJet and the worker Deployments

env:
  TOOLJET_WORKFLOW_CONCURRENCY: "5"
```

To use your own Redis instead of the chart's, leave `redis.enabled` off and add its connection under `env`: `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`, and for a Redis ACL user, both `REDIS_USERNAME` and `REDIS_USER`. Then run `helm upgrade`, as below.

Moving from Temporal-based workflows? See the [Workflow Migration Guide](/docs/setup/workflow-temporal-to-bullmq-migration).

## Upgrading to the Latest LTS Version {#upgrading-to-the-latest-lts-version}

<Anchors ids="prerequisites-for-upgrading" />

<Steps items={[
  ['Back up', 'Back up both databases, so you can go back if you need to.'],
  ['Choose the version', 'Set the ToolJet image tag in values.yaml, or keep ee-lts-latest.'],
  ['Upgrade', 'Run helm upgrade with the same values.yaml.'],
]} />

The chart uses `tooljet/tooljet:ee-lts-latest` by default. To decide yourself when to upgrade, pin a version from [Deployment Version](/docs/setup/choose-your-tooljet) in `values.yaml`:

```yaml
apps:
  tooljet:
    deployment:
      image:
        tag: v4.x.x-lts
```

Then upgrade with the same `values.yaml`:

```bash
helm repo update
helm upgrade tooljet tooljet/tooljet -f values.yaml
```

If you keep `ee-lts-latest`, restart the pods to pull the newest LTS version: `kubectl rollout restart deployment/tooljet deployment/tooljet-worker-deployment`.

:::warning
- **Use the same keys.** Upgrade with the `lockbox_key` you installed with. ToolJet needs it to read your data source credentials.
- **Coming from ToolJet 3?** Read the [v4 Migration Guide](/docs/setup/upgrade-to-v4/) first, for the breaking changes.
- **On a version earlier than v2.23.0-ee2.10.2?** Upgrade to v2.23.0-ee2.10.2 first.
:::
