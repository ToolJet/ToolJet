---
id: kubernetes
title: Deploying ToolJet on Kubernetes
slug: /setup/kubernetes/
sidebar_label: Kubernetes
---

import { PlatformMap, SetupBuilder, Workers, Steps } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

Kubernetes runs ToolJet as a Deployment in your cluster, with its settings in a Secret and an Ingress in front. This guide works on any cluster. On GKE, AKS, EKS or OpenShift, follow their own guides, which add the load balancer each one uses. To install with one command instead, use the [Helm chart](/docs/setup/helm).

<PlatformMap platform="kubernetes" />

## Before You Begin {#before-you-begin}

- **A Kubernetes cluster** you can reach with `kubectl`, with room for a pod with 1 vCPU and 4 GB of memory. See [System Requirements](/docs/setup/system-requirements).
- **A PostgreSQL 16 database** the cluster can reach. Its user needs permission to create databases, because ToolJet creates its two databases the first time it starts.
- **An ingress controller**, such as [ingress-nginx](https://kubernetes.github.io/ingress-nginx/), and a domain name. For HTTPS, put your certificate in a TLS Secret, or let a tool such as [cert-manager](https://cert-manager.io/) create one.
- **Outbound access to ToolJet's AI domains**, to use ToolJet AI. See [Whitelisting Network Access](/docs/setup/tooljet-ai/managed-with-self-hosted#whitelisting-network-access).

## Deploy ToolJet {#deploy-tooljet}

<Anchors ids="application-configuration database-1-application-database-pg_db database-2-tooljet-database-tooljet_db postgrest-configuration-required" />

### 1. Create the Manifests {#create-the-manifests}

Enter your address and database, and you get three files:

- `tooljet-secret.yaml` holds ToolJet's settings in a Secret named `tooljet-server`.
- `tooljet.yaml` runs one ToolJet pod and a Service for it.
- `ingress.yaml` sends your domain to that Service through ingress-nginx. For another controller, change `ingressClassName`. For HTTPS, it expects your certificate in a Secret named `tooljet-tls`.

<SetupBuilder platform="kubernetes" />

For other settings, such as email or single sign-on, add variables from [Environment Variables](/docs/setup/env-vars) under `stringData`. If ToolJet connects to HTTPS services with self-signed certificates, mount the certificates from a Secret, and set [`NODE_EXTRA_CA_CERTS`](/docs/setup/env-vars#NODE_EXTRA_CA_CERTS) to the file.

### 2. Apply Them {#apply-the-manifests}

```bash
kubectl apply -f tooljet-secret.yaml -f tooljet.yaml -f ingress.yaml
```

The first start takes a few minutes, while ToolJet sets up its databases. Follow along with its log:

```bash
kubectl logs -f deployment/tooljet
```

When the log says `TOOLJET APPLICATION STARTED SUCCESSFULLY`, point your domain at your ingress controller's address, open ToolJet and create the first admin account.

The Deployment runs one pod and uses the `Recreate` strategy, so it stops the old pod before it starts a new one. Each pod has its own built-in Redis, and two of them at once would each run the workflow schedules. To run more pods, add a shared Redis first, as in [Workflows and More Pods](#workflows).

## Workflows and More Pods {#workflows}

<Anchors ids="enabling-workflow-scheduling deploying-redis-for-workflows" />

Workflow schedules, and ToolJet's other background jobs, run only in pods with `WORKER=true`. One pod can run them itself, with the Redis built into its image. To run two or more pods, or separate workers, connect them all to one shared Redis, so they can coordinate the jobs.

<Workers platform="kubernetes" />

With a shared Redis in place, you can raise `replicas` in `tooljet.yaml` and change its strategy to `RollingUpdate`. Moving from Temporal-based workflows? See the [Workflow Migration Guide](/docs/setup/workflow-temporal-to-bullmq-migration/).

## Upgrading to the Latest LTS Version {#upgrading-to-the-latest-lts-version}

<Anchors ids="prerequisites-for-upgrading" />

<Steps items={[
  ['Back up', 'Back up both databases, so you can go back if you need to.'],
  ['Change the image', 'Set the ToolJet image to the version you want.'],
  ['Roll it out', 'Kubernetes replaces the pod, and ToolJet updates its databases when it starts.'],
]} />

Pick the version from [Deployment Version](/docs/setup/choose-your-tooljet):

```bash
kubectl set image deployment/tooljet tooljet=tooljet/tooljet:v4.x.x-lts
kubectl rollout status deployment/tooljet
```

If you keep `ee-lts-latest`, restart the Deployment instead, and it pulls the newest LTS version: `kubectl rollout restart deployment/tooljet`. Do the same for `tooljet-worker` if you run workers.

:::warning
- **Coming from ToolJet 3?** Read the [v4 Migration Guide](/docs/setup/upgrade-to-v4/) first, for the breaking changes.
- **On a version earlier than v2.23.0-ee2.10.2?** Upgrade to v2.23.0-ee2.10.2 first.
:::
