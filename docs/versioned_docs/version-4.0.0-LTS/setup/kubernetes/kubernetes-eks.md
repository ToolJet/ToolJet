---
id: kubernetes-eks
title: Deploying ToolJet on Kubernetes (EKS)
slug: /setup/kubernetes-eks/
sidebar_label: Kubernetes (EKS)
---

import { PlatformMap, SetupBuilder, Workers, Steps } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

Amazon EKS runs ToolJet in your EKS cluster. The AWS Load Balancer Controller turns an Ingress into an Application Load Balancer in front of it, with your certificate from AWS Certificate Manager, and Amazon RDS for PostgreSQL holds your data.

<PlatformMap platform="kubernetes-eks" />

## Before You Begin {#before-you-begin}

- **An EKS cluster**, and `kubectl` connected to it with `aws eks update-kubeconfig`. To create one, see [AWS's guide](https://docs.aws.amazon.com/eks/latest/userguide/create-cluster.html). The ToolJet pod needs 1 vCPU and 4 GB of memory. See [System Requirements](/docs/setup/system-requirements).
- **The [AWS Load Balancer Controller](https://docs.aws.amazon.com/eks/latest/userguide/aws-load-balancer-controller.html)**, installed in the cluster.
- **An Amazon RDS for PostgreSQL 16 database**, whose security group lets the pods connect. Its user needs permission to create databases, because ToolJet creates its two databases the first time it starts.
- **A certificate for your domain** in AWS Certificate Manager, for HTTPS.
- **Outbound access to ToolJet's AI domains**, to use ToolJet AI. See [Whitelisting Network Access](/docs/setup/tooljet-ai/managed-with-self-hosted#whitelisting-network-access).

## Deploy ToolJet {#deploy-tooljet}

<Anchors ids="application-configuration database-1-application-database-pg_db database-2-tooljet-database-tooljet_db postgrest-configuration-required ssl-configuration-for-aws-rds-postgresql" />

### 1. Create the Manifests {#create-the-manifests}

Enter your address and your RDS database. You get three files:

- `tooljet-secret.yaml` holds ToolJet's settings in a Secret named `tooljet-server`.
- `tooljet.yaml` runs one ToolJet pod and a Service for it.
- `ingress.yaml` creates the Application Load Balancer. Replace `<your-acm-certificate-arn>` with your certificate's ARN.

<SetupBuilder platform="kubernetes-eks" />

The image includes the Amazon RDS certificate bundle at `/home/appuser/certs/global-bundle.pem`, and refreshes it each time the pod starts. To connect over SSL, set `NODE_EXTRA_CA_CERTS` to it, as the manifests do, with no ConfigMap or volume needed.

For other settings, add variables from [Environment Variables](/docs/setup/env-vars) under `stringData`.

### 2. Apply Them {#apply-the-manifests}

```bash
kubectl apply -f tooljet-secret.yaml -f tooljet.yaml -f ingress.yaml
kubectl logs -f deployment/tooljet
```

When the log says `TOOLJET APPLICATION STARTED SUCCESSFULLY`, get the load balancer's DNS name with `kubectl get ingress tooljet`. Point your domain at it, for example with a Route 53 alias record, then open your address and create the first admin account.

## Workflows and More Pods {#workflows}

<Anchors ids="enabling-workflow-scheduling deploying-redis-for-workflows" />

Workflow schedules, and ToolJet's other background jobs, run only in pods with `WORKER=true`. One pod can run them itself, with the Redis built into its image. To run two or more pods, or separate workers, connect them all to one shared Redis, such as Amazon ElastiCache, so they can coordinate the jobs.

<Workers platform="kubernetes-eks" />

Moving from Temporal-based workflows? See the [Workflow Migration Guide](/docs/setup/workflow-temporal-to-bullmq-migration/).

## Upgrading to the Latest LTS Version {#upgrading-to-the-latest-lts-version}

<Anchors ids="prerequisites-for-upgrading" />

<Steps items={[
  ['Back up', 'Take a snapshot of your RDS database, so you can go back if you need to.'],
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
