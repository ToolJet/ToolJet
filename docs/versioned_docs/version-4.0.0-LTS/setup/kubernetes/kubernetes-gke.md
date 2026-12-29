---
id: kubernetes-gke
title: Deploying ToolJet on Kubernetes (GKE)
slug: /setup/kubernetes-gke/
sidebar_label: Kubernetes (GKE)
---

import { PlatformMap, SetupBuilder, Workers, Steps } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

Google Kubernetes Engine runs ToolJet in your GKE cluster. A GKE Ingress puts a Google Cloud load balancer in front of it, at a static IP address, with a Google-managed certificate for your domain, and Cloud SQL for PostgreSQL holds your data.

<PlatformMap platform="kubernetes-gke" />

## Before You Begin {#before-you-begin}

- **A VPC-native GKE cluster**, and `kubectl` connected to it with `gcloud container clusters get-credentials`. The ToolJet pod needs 1 vCPU and 4 GB of memory. See [System Requirements](/docs/setup/system-requirements).
- **A Cloud SQL for PostgreSQL 16 instance with a private IP address**, in the cluster's VPC network. Its user needs permission to create databases, because ToolJet creates its two databases the first time it starts.
- **A domain name** you can add a DNS record to.
- **Outbound access to ToolJet's AI domains**, to use ToolJet AI. See [Whitelisting Network Access](/docs/setup/tooljet-ai/managed-with-self-hosted#whitelisting-network-access).

## Deploy ToolJet {#deploy-tooljet}

<Anchors ids="application-configuration database-1-application-database-pg_db database-2-tooljet-database-tooljet_db postgrest-configuration-required" />

### 1. Reserve a Static IP Address {#reserve-a-static-ip-address}

```bash
gcloud compute addresses create tooljet-ip --global
gcloud compute addresses describe tooljet-ip --global --format="value(address)"
```

Add a DNS `A` record that points your domain at this address. Google needs it to issue the certificate.

### 2. Create the Manifests {#create-the-manifests}

Enter your address and your Cloud SQL instance's private IP address. You get three files:

- `tooljet-secret.yaml` holds ToolJet's settings in a Secret named `tooljet-server`.
- `tooljet.yaml` runs one ToolJet pod, and a Service set up for container-native load balancing.
- `ingress.yaml` creates the load balancer at `tooljet-ip`, with a Google-managed certificate for your domain. The load balancer checks the pod's readiness probe, `/api/health`.

<SetupBuilder platform="kubernetes-gke" />

For other settings, add variables from [Environment Variables](/docs/setup/env-vars) under `stringData`.

### 3. Apply Them {#apply-the-manifests}

```bash
kubectl apply -f tooljet-secret.yaml -f tooljet.yaml -f ingress.yaml
kubectl logs -f deployment/tooljet
```

When the log says `TOOLJET APPLICATION STARTED SUCCESSFULLY`, ToolJet is running. Google can take a while to issue the certificate. Check on it with `kubectl describe managedcertificate tooljet-cert`, and see [Using Google-managed SSL certificates](https://cloud.google.com/kubernetes-engine/docs/how-to/managed-certs). Once it's active, open your address and create the first admin account.

## Workflows and More Pods {#workflows}

<Anchors ids="enabling-workflow-scheduling deploying-redis-for-workflows" />

Workflow schedules, and ToolJet's other background jobs, run only in pods with `WORKER=true`. One pod can run them itself, with the Redis built into its image. To run two or more pods, or separate workers, connect them all to one shared Redis, such as Memorystore for Redis, so they can coordinate the jobs.

<Workers platform="kubernetes-gke" />

Moving from Temporal-based workflows? See the [Workflow Migration Guide](/docs/setup/workflow-temporal-to-bullmq-migration/).

## Upgrading to the Latest LTS Version {#upgrading-to-the-latest-lts-version}

<Anchors ids="prerequisites-for-upgrading" />

<Steps items={[
  ['Back up', 'Back up your Cloud SQL instance, so you can go back if you need to.'],
  ['Change the image', 'Set the ToolJet image to the version you want.'],
  ['Roll it out', 'Kubernetes replaces the pod, and ToolJet updates its databases when it starts.'],
]} />

Pick the version from [Deployment Version](/docs/setup/choose-your-tooljet):

```bash
kubectl set image deployment/tooljet tooljet=tooljet/tooljet:v4.x.x-lts
kubectl rollout status deployment/tooljet
```

If you keep `ee-lts-latest`, run `kubectl rollout restart deployment/tooljet` instead, and it pulls the newest LTS version.

:::warning
- **Coming from ToolJet 3?** Read the [v4 Migration Guide](/docs/setup/upgrade-to-v4/) first, for the breaking changes.
- **On a version earlier than v2.23.0-ee2.10.2?** Upgrade to v2.23.0-ee2.10.2 first.
:::
