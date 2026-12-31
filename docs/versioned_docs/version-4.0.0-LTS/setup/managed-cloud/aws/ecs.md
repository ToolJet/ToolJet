---
id: ecs
title: Deploying ToolJet on Amazon ECS
slug: /setup/ecs/
sidebar_label: ECS
---

import { PlatformMap, SetupBuilder, Workers, Steps } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

Amazon ECS runs ToolJet as a container on AWS Fargate, so there are no servers for you to manage. An Application Load Balancer sends people to it, and Amazon RDS for PostgreSQL holds your data. AWS keeps the container running and replaces it if it fails.

<PlatformMap platform="ecs" />

## Before You Begin {#before-you-begin}

- **An Amazon RDS for PostgreSQL 16 database**, in the VPC the tasks will run in. Its user needs permission to create databases, because ToolJet creates its two databases the first time it starts. For its size, see [System Requirements](/docs/setup/system-requirements#postgresql).
- **Outbound access to ToolJet's AI domains**, to use ToolJet AI. See [Whitelisting Network Access](/docs/setup/tooljet-ai/managed-with-self-hosted#whitelisting-network-access).

## Deploy Automatically {#automated-deployment-options}

<Anchors ids="deploy-using-terraform deploy-using-cloudformation complete-infrastructure-setup-recommended-for-new-deployments deploy-into-existing-infrastructure" />

ToolJet's templates create everything ToolJet needs on ECS for you:

- **Terraform**, if you keep your infrastructure in Terraform: the [ToolJet Terraform for ECS](https://github.com/ToolJet/ToolJet/tree/develop/terraform/ECS) module creates the VPC, cluster, task definition, load balancer and security groups.
- **CloudFormation, with everything included**, for a new deployment: the VPC, subnets, security groups, load balancer, ECS cluster, RDS and ElastiCache.
  <!-- TODO verify: this S3 object returned 403 (Requester Pays) on 2026-12-29 -->
  ```bash
  curl -LO https://tooljet-deployments.s3.us-west-1.amazonaws.com/cloudformation/Cloudformation-template-one-click.yml
  ```
- **CloudFormation, into what you have**, if you already have a VPC, an RDS database or an ElastiCache cluster:
  <!-- TODO verify: this S3 object returned 403 (Requester Pays) on 2026-12-29 -->
  ```bash
  curl -LO https://tooljet-deployments.s3.us-west-1.amazonaws.com/cloudformation/Cloudformation-deploy.yml
  ```

## Deploy Manually {#deploying-tooljet}

<Anchors ids="application-configuration database-1-application-database-pg_db database-2-internal-database-tooljet_db postgrest-configuration-required ssl-configuration-for-aws-rds-postgresql" />

These steps set up one ToolJet task. Change the sizes and settings to suit you.

### 1. Create the Load Balancer {#create-the-load-balancer}

Create a target group with the **IP addresses** target type, on port `3000`, with `/api/health` as its health check path. Then create an Application Load Balancer that forwards to it. For the details, see [AWS's guide](https://docs.aws.amazon.com/AmazonECS/latest/userguide/create-application-load-balancer.html).

### 2. Create the Task Definition {#create-the-task-definition}

1. Create a task definition for **AWS Fargate**, on **Linux/X86_64**, with **1 vCPU** and **4 GB** of memory, and choose its IAM roles.
   <!-- TODO screenshot: recapture with 4 GB of memory -->
   <img className="screenshot-full img-full screenshot-cropped" src="/img/setup/ecs/ecs-4-cropped.png" alt="Creating an ECS task definition for Fargate" />
2. Add the container: name it, for example `tooljet`, set the image to `tooljet/tooljet:ee-lts-latest`, and map container port `3000` over TCP.
   <img className="screenshot-full img-full screenshot-cropped" src="/img/setup/ecs/ecs-5-cropped.png" alt="Adding the ToolJet container with port 3000" />
3. Add the environment variables. Enter your address and database here, then add the variables one by one, or paste the JSON into the task definition's JSON editor.

   <SetupBuilder platform="ecs" />

   Keep the keys and passwords in [AWS Secrets Manager or Systems Manager Parameter Store](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/specifying-sensitive-data-secrets.html) rather than as plain values, or load the variables from an [environment file in S3](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/taskdef-envfiles.html).
   <img className="screenshot-full img-full screenshot-cropped" src="/img/setup/ecs/ecs-6-cropped.png" alt="Environment variables for the ToolJet container" />
4. Under **Docker configuration**, set the command to `npm,run,start:prod`, and turn on **Use log collection**.
   <img className="screenshot-full img-full screenshot-cropped" src="/img/setup/ecs/ecs-8-cropped.png" alt="The container command and log collection" />

The image includes the Amazon RDS certificate bundle at `/home/appuser/certs/global-bundle.pem`, and refreshes it each time the container starts. To connect over SSL, set `NODE_EXTRA_CA_CERTS` to it, as the builder does.

### 3. Create the Service {#create-the-service}

1. In your cluster, create a service with the **Fargate** launch type, choose the task definition, and name the service. <br />
   <img className="screenshot-full img-m screenshot-cropped" src="/img/setup/ecs/ecs-9-cropped.png" alt="Choosing Fargate for the ECS service" />
2. Set **Desired tasks** to `1`. To run more, first connect every task to a shared Redis, as in [Workflows and More Tasks](#workflows). <br />
   <!-- TODO screenshot: recapture with 1 desired task -->
   <img className="screenshot-full img-l screenshot-cropped" src="/img/setup/ecs/ecs-10-cropped.png" alt="The service's deployment configuration" />
3. Choose your VPC, subnets and security group. The security group must let the load balancer reach the task on port `3000`.
   <img className="screenshot-full img-l screenshot-cropped" src="/img/setup/ecs/ecs-11-cropped.png" alt="The service's networking settings" />
4. Under **Load balancing**, choose your Application Load Balancer and the target group you created. Set the **Health check grace period** to `900` seconds, because ToolJet sets up its databases each time it starts, before it answers health checks.

When the task is running and healthy, open your address and create the first admin account. If people will use the load balancer's own DNS name, set `TOOLJET_HOST` to it and update the service.

## Workflows and More Tasks {#workflows}

<Anchors ids="enabling-workflow-scheduling setting-up-redis-for-workflows" />

Workflow schedules, and ToolJet's other background jobs, run only in tasks with `WORKER=true`. One task can run them itself, with the Redis built into its image. To run two or more tasks, or separate workers, connect them all to one shared Redis, so they can coordinate the jobs.

<Workers platform="ecs" />

For the shared Redis, we recommend an Amazon ElastiCache for Redis cluster:

- A `cache.t3.medium` node or larger, with at least one replica and automatic failover.
- `maxmemory-policy` set to `noeviction` in its parameter group, so no workflow jobs are lost.
- A security group that lets the tasks reach it on port `6379`.
- With in-transit encryption on, set `REDIS_TLS=true`.

Moving from Temporal-based workflows? See the [Workflow Migration Guide](/docs/setup/workflow-temporal-to-bullmq-migration/).

## Upgrading to the Latest LTS Version {#upgrading-to-the-latest-lts-version}

<Anchors ids="prerequisites-for-upgrading" />

<Steps items={[
  ['Back up', 'Take a snapshot of your RDS database, so you can go back if you need to.'],
  ['New revision', 'Create a revision of the task definition with the image tag you want.'],
  ['Update the service', 'Update the service to the new revision. ECS replaces the task with a new one.'],
]} />

Pick the image tag from [Deployment Version](/docs/setup/choose-your-tooljet), for example `tooljet/tooljet:v4.x.x-lts`. ToolJet updates its databases when the new task starts. If your task definition uses `ee-lts-latest`, update the service with **Force new deployment** to get the newest LTS version.

:::warning
- **Coming from ToolJet 3?** Read the [v4 Migration Guide](/docs/setup/upgrade-to-v4/) first, for the breaking changes.
- **On a version earlier than v2.23.0-ee2.10.2?** Upgrade to v2.23.0-ee2.10.2 first.
:::
