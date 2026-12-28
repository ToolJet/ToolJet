---
id: system-requirements
title: System Requirements
slug: /setup/system-requirements/
description: The machines, operating systems, PostgreSQL and Redis a self-hosted ToolJet needs.
---

import { Sizer, Hosts, Links } from '@site/src/components/DeployOverview';

A self-hosted ToolJet is made of a few parts: the ToolJet server, which runs from the official Docker image `tooljet/tooljet:ee-lts-latest`, a PostgreSQL database that holds your applications and data, and, once you grow beyond a single instance, a shared Redis. This page covers what each part needs, so you can plan your machines before you deploy.

Choose how you'll run ToolJet below to see the parts you need and the smallest machine each one runs on. Treat these as starting points, and give each part more room as your users and data grow.

<Sizer />

## Where ToolJet runs {#operating-systems}

ToolJet's images are built for Linux on 64-bit x86 processors, and they run on any machine like that, whether it's a virtual machine, a cloud container service or a node in a Kubernetes cluster.

<Hosts />

## PostgreSQL {#postgresql}

ToolJet keeps everything it needs in PostgreSQL, so this is the part to size most carefully. We recommend PostgreSQL 16, on a machine with at least 2 vCPUs, 8 GB of memory and 20 GB of storage. Storage grows with your data, so plan for more as your applications are used.

ToolJet uses two databases: `PG_DB` holds your applications, users and settings, and `TOOLJET_DB` holds the tables you create in ToolJet Database. Both can live on the same PostgreSQL server.

If you're on PostgreSQL 13, ToolJet keeps working with it. PostgreSQL 13 reached its end of life in November 2025, though, so we recommend moving to 16 for better performance and continued updates.

<Links items={[
  ['/docs/setup/migration/postgresql-13-16/aws/overview', 'PostgreSQL 13 to 16', 'Upgrade the database on AWS, Azure or GCP.'],
  ['/docs/setup/env-vars', 'Environment variables', 'Connect ToolJet to its two databases.'],
]} />

## Redis {#redis}

With a single ToolJet instance, ToolJet uses the Redis built into its image, and there's nothing for you to set up. Once you run more than one instance, or separate workers for workflows, they need one Redis they can all share to coordinate workflow jobs, so you'll add an external Redis. We recommend Redis 7.

Give it at least 1 vCPU, 512 MB of memory (1 GB for production workloads) and 1 GB of storage. Because it holds the workflow job queue, turn on persistence (AOF) and set `maxmemory-policy` to `noeviction`, so no jobs are lost.

<Links items={[
  ['/docs/setup/env-vars#redis-configuration', 'Redis settings', 'The environment variables that connect ToolJet to Redis.'],
  ['/docs/setup/workflow-temporal-to-bullmq-migration', 'Workflow workers', 'Run workflow jobs in separate worker containers.'],
  ['/docs/setup/choose-your-tooljet', 'Deployment version', 'Pick the ToolJet version to deploy.'],
]} />
