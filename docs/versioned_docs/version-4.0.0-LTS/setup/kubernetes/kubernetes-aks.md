---
id: kubernetes-aks
title: Deploying ToolJet on Kubernetes (AKS)
slug: /setup/kubernetes-aks/
sidebar_label: Kubernetes (AKS)
---

import { PlatformMap, SetupBuilder, Workers, Steps } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

Azure Kubernetes Service runs ToolJet in your AKS cluster. A Service of type LoadBalancer gives it an Azure load balancer at a static public IP address, and Azure Database for PostgreSQL holds your data.

<PlatformMap platform="kubernetes-aks" />

## Before You Begin {#before-you-begin}

- **An AKS cluster**, and `kubectl` connected to it with `az aks get-credentials`. To create one, see [Azure's quickstart](https://learn.microsoft.com/en-us/azure/aks/learn/quick-kubernetes-deploy-portal). The ToolJet pod needs 1 vCPU and 4 GB of memory. See [System Requirements](/docs/setup/system-requirements).
- **An Azure Database for PostgreSQL flexible server, on PostgreSQL 16**, that the cluster can reach. Its user needs permission to create databases, because ToolJet creates its two databases the first time it starts.
- **Outbound access to ToolJet's AI domains**, to use ToolJet AI. See [Whitelisting Network Access](/docs/setup/tooljet-ai/managed-with-self-hosted#whitelisting-network-access).

## Deploy ToolJet {#deploy-tooljet}

<Anchors ids="application-configuration database-1-application-database-pg_db database-2-tooljet-database-tooljet_db postgrest-configuration-required" />

### 1. Create a Static IP Address {#create-a-static-ip-address}

```bash
az network public-ip create \
  --resource-group <resource-group> \
  --name tooljet-ip \
  --sku Standard \
  --allocation-method static
```

If the IP address isn't in the cluster's node resource group, give the cluster's identity the **Network Contributor** role on its resource group. See [Use a static public IP address](https://learn.microsoft.com/en-us/azure/aks/static-ip).

### 2. Create the Manifests {#create-the-manifests}

Enter your address and database. You get two files:

- `tooljet-secret.yaml` holds ToolJet's settings in a Secret named `tooljet-server`.
- `tooljet.yaml` runs one ToolJet pod, and a LoadBalancer Service at `tooljet-ip`. Replace `<resource-group-of-the-ip>` with the IP address's resource group.

<SetupBuilder platform="kubernetes-aks" />

For other settings, add variables from [Environment Variables](/docs/setup/env-vars) under `stringData`.

### 3. Apply Them {#apply-the-manifests}

```bash
kubectl apply -f tooljet-secret.yaml -f tooljet.yaml
kubectl logs -f deployment/tooljet
```

When the log says `TOOLJET APPLICATION STARTED SUCCESSFULLY`, open your address and create the first admin account. If you use a domain, point it at the static IP address.

The load balancer serves plain HTTP on port 80. For HTTPS, put an ingress controller in front of ToolJet, such as the [application routing add-on](https://learn.microsoft.com/en-us/azure/aks/app-routing), and change the Service's type to `ClusterIP`. The [Kubernetes guide](/docs/setup/kubernetes#create-the-manifests) has an example Ingress.

## Workflows and More Pods {#workflows}

<Anchors ids="enabling-workflow-scheduling deploying-redis-for-workflows" />

Workflow schedules, and ToolJet's other background jobs, run only in pods with `WORKER=true`. One pod can run them itself, with the Redis built into its image. To run two or more pods, or separate workers, connect them all to one shared Redis, so they can coordinate the jobs.

<Workers platform="kubernetes-aks" />

Moving from Temporal-based workflows? See the [Workflow Migration Guide](/docs/setup/workflow-temporal-to-bullmq-migration/).

## Upgrading to the Latest LTS Version {#upgrading-to-the-latest-lts-version}

<Anchors ids="prerequisites-for-upgrading" />

<Steps items={[
  ['Back up', 'Back up your PostgreSQL server, so you can go back if you need to.'],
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
