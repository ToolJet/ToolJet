---
id: workflow-temporal-to-bullmq-migration
title: Migrating Workflows from Temporal to BullMQ
slug: /setup/workflow-temporal-to-bullmq-migration/
sidebar_label: Workflow Migration - Temporal to BullMQ
---

import { EngineMap, Steps, WorkerPlanner, Checklist, Symptoms, Symptom } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

ToolJet used to schedule and run workflows with Temporal, which meant running a Temporal server and a separate workflow worker next to ToolJet. ToolJet now uses **BullMQ**, a job queue that runs on Redis. Your workflows work exactly as before, with fewer services to run: ToolJet runs workflows itself, using the Redis built into its image, or one shared Redis when you run more than one container.

This guide moves an existing deployment from Temporal to BullMQ.

:::note
This guide is for ToolJet **v3.20.37-LTS and later**. Versions before v3.20.37-LTS use Temporal.
:::

## What Changes {#overview}

<Anchors ids="why-migrate benefits-of-bullmq-based-workflows architecture-comparison" />

Switch between the two to see what you can remove. Point at any part to see what it does.

<EngineMap />

- **A simpler deployment.** There's no Temporal server to deploy and look after.
- **The Redis you already have.** Workflows use ToolJet's built-in Redis, or the shared Redis you add to scale out.
- **Flexible scaling.** Run workflows in the ToolJet container, or in dedicated workers you scale on their own.
- **Better visibility.** Follow each run's status, and retry it.

## How It Works {#how-it-works}

1. **Scheduling.** When you schedule a workflow, ToolJet saves the schedule in PostgreSQL, and creates a matching job in Redis with BullMQ.
2. **Queues.** Two BullMQ queues hold the work: `workflow-schedule-queue` for scheduled triggers, and `workflow-execution-queue` for runs.
3. **Workers.** Every ToolJet container with `WORKER=true` takes jobs from these queues and runs them.
4. **Recovery.** When a worker starts, ToolJet loads every active schedule from PostgreSQL and recreates it in Redis, so no schedule is lost in a deployment.

## Migration Steps {#migration-steps}

<Steps items={[
  ['Review', 'Find the Temporal variables and services in your deployment.'],
  ['Set up Redis', 'Use the built-in Redis, or a shared one for more than one container.'],
  ['Set the variables', 'Set WORKER=true, and point ToolJet at your Redis.'],
  ['Deploy', 'Apply the new settings, and restart ToolJet.'],
  ['Remove Temporal', 'Once it works, delete the Temporal server and worker.'],
  ['Verify', 'Schedule and run a workflow, and check the logs.'],
]} />

### 1. Review Your Current Setup {#1-review-current-setup}

Find these Temporal variables in your deployment. ToolJet no longer uses them, so you'll remove them:

```bash
ENABLE_WORKFLOW_SCHEDULING=true
WORKFLOW_WORKER=true
TOOLJET_WORKFLOWS_TEMPORAL_NAMESPACE=default
TEMPORAL_SERVER_ADDRESS=temporal:7233
```

Also note the Temporal services you run, which you'll remove at the end: the **Temporal server**, and the **workflow worker**, a ToolJet container or pod with `WORKFLOW_WORKER=true`.

### 2. Set Up Redis {#2-set-up-redis}

With **one** ToolJet container, you don't need to set up anything: workflows use the Redis built into the ToolJet image.

:::warning A shared Redis for more than one container
When you run separate workers, or more than one ToolJet container, every container must use **one external Redis**, so they share the same job queues. The built-in Redis works only when the server and the worker are the same container.
:::

A shared Redis needs:

| Setting | Value |
|:--|:--|
| Version | Redis 6 or later. Redis 7 is recommended. |
| `maxmemory-policy` | `noeviction`, which BullMQ requires, so Redis never drops a job to free memory. |
| Persistence | Append-only file (AOF) turned on, so jobs survive a Redis restart. |

If you run Redis yourself, this configuration covers all three:

```conf
# Persistence
appendonly yes
appendfilename "appendonly.aof"
appendfsync everysec

# Memory: BullMQ needs noeviction
maxmemory-policy noeviction

# RDB snapshots
save 900 1
save 300 10
save 60 10000
```

With a managed Redis, such as Amazon ElastiCache, Azure Cache for Redis or Google Cloud Memorystore, set `maxmemory-policy` to `noeviction` in its settings, and turn on the persistence it offers. For what to run on your platform, see [Workers on Your Platform](#scaling-workflows-with-dedicated-workers) below.

### 3. Update Environment Variables {#3-update-environment-variables}

| Variable | Description | Default |
|:--|:--|:--|
| `WORKER` | Set `true` on every container that should run workflow jobs. At least one container needs it. | Unset |
| `REDIS_HOST` | Your Redis host. Leave it unset, or `localhost`, to use the built-in Redis. | `localhost` |
| `REDIS_PORT` | Your Redis port. | `6379` |
| `REDIS_PASSWORD` | Your Redis password, if it needs one. | Unset |
| `REDIS_USERNAME`, `REDIS_USER` | A Redis ACL user, if it needs one. Set both to the same name. | Unset |
| `REDIS_DB` | The Redis database number. | `0` |
| `REDIS_TLS` | Set `true` to connect to Redis over TLS. | `false` |
| `TOOLJET_WORKFLOW_CONCURRENCY` | How many workflow jobs each worker runs at the same time. | `5` |
| `WORKFLOW_TIMEOUT_SECONDS` | The longest a workflow can run, in seconds. | `60` |

With the built-in Redis, `WORKER=true` is all you need to set.

### 4. Deploy the New Configuration {#4-deploy-updated-configuration}

Remove the Temporal variables, add the new ones, and restart ToolJet:

- **Docker Compose:** update `.env` and `docker-compose.yaml`, then run `docker compose up -d`.
- **Kubernetes:** update your Secret or manifests, run `kubectl apply -f <file>`, then `kubectl rollout restart deployment/tooljet`.
- **AWS ECS:** create a new revision of the task definition with the new variables, and update the service to it.
- **Azure Container Apps** and **Google Cloud Run:** change the environment variables, and deploy a new revision.

### 5. Remove the Temporal Infrastructure {#5-remove-temporal-infrastructure}

Once workflows run on BullMQ, remove the Temporal services. Use the names from your own deployment. For example:

- **Kubernetes:**
  ```bash
  kubectl delete deployment temporal-server temporal-worker
  kubectl delete service temporal-service
  ```
- **Docker Compose:** delete the `temporal-server` and `temporal-worker` services from `docker-compose.yaml`, then run `docker compose up -d --remove-orphans`.
- **AWS ECS:** stop and delete the Temporal services, and deregister their task definitions.

### 6. Verify the Migration {#6-verify-migration}

<Checklist id="temporal-to-bullmq" title="Check that workflows run" items={[
  ['schedule', 'Create a scheduled workflow, and see it run on time'],
  ['run', 'Trigger a workflow, and see it finish'],
  ['logs', 'Check the ToolJet logs for errors'],
]} />

## Scaling Workflows with Dedicated Workers {#scaling-workflows-with-dedicated-workers}

<Anchors ids="why-dedicated-workers architecture deployment-configuration kubernetes-example docker-compose-example aws-ecs-example" />

When you run a lot of workflows, you can move them to **dedicated workers**: containers that run the same image with `WORKER=true`, take jobs from the shared Redis, and serve no web traffic. The ToolJet container that serves the app sets `WORKER=false`.

- **Better use of resources.** The app and the workflows each get their own compute.
- **Independent scaling.** Add workers as the job queue grows.
- **Reliability.** A busy web server doesn't hold up workflows, and the other way round.
- **Cost.** Size the web containers and the workers differently.

### Workers on Your Platform {#workers-on-your-platform}

Choose where you run ToolJet, then how to run workflows there:

<WorkerPlanner />

Each deployment guide covers this in full: [Docker](/docs/setup/docker#workflows), [Kubernetes](/docs/setup/kubernetes#workflows), [AWS ECS](/docs/setup/ecs#workflows), [Google Cloud Run](/docs/setup/google-cloud-run#workflows) and [Azure Container Apps](/docs/setup/azure-container#workflows).

### Worker Scaling Considerations {#worker-scaling-considerations}

**When to add capacity:** when the queue consistently holds more than 100 jobs, when jobs take longer to start, or when workflows time out.

**How to add it:**

- **Horizontally:** run more workers.
- **Vertically:** raise `TOOLJET_WORKFLOW_CONCURRENCY`, so each worker runs more jobs at once.
- **Both**, as you need.

**What to watch:** how long jobs take, how many fail, Redis memory use, and the ToolJet logs.

## Monitoring and Troubleshooting {#monitoring-and-troubleshooting}

<Anchors ids="common-issues workflows-not-executing jobs-failing-repeatedly schedules-lost-after-restart" />

Choose what you see:

<Symptoms>

<Symptom title="Workflows don't run" error="Scheduled, but never run">

1. Make sure at least one container has `WORKER=true`.
2. Check that ToolJet can reach Redis. From a ToolJet container, run:
   ```bash
   redis-cli -h "$REDIS_HOST" -p "$REDIS_PORT" ping
   ```
   Add `-a "$REDIS_PASSWORD"` if your Redis has a password. It should answer `PONG`.
3. Look for errors in the worker's logs.
4. Check that Redis has `maxmemory-policy` set to `noeviction`.

</Symptom>

<Symptom title="Jobs keep failing" error="Workflow jobs fail repeatedly">

1. Read the error in the ToolJet logs.
2. Check the settings of the workflow's nodes.
3. Check Redis memory: a full Redis can't take new jobs.
4. If workflows stop part-way, check `WORKFLOW_TIMEOUT_SECONDS`.

</Symptom>

<Symptom title="Schedules stop after a restart" error="Schedules don't trigger">

1. Check the logs from when the worker started, when ToolJet loads the schedules from PostgreSQL.
2. Check that Redis persistence (AOF) works.
3. Make sure the connection to PostgreSQL is stable.
4. Check that Redis has enough memory.

</Symptom>

</Symptoms>

## FAQ {#faq}

<details id="tj-dropdown">
<summary>Do I need to recreate my workflows?</summary>

No. Your workflows and their schedules are stored in PostgreSQL, and keep working with BullMQ. When a worker starts, ToolJet loads them by itself.
</details>

<details id="tj-dropdown">
<summary>Can I use the built-in Redis for workflows?</summary>

Yes, when you run **one** container, which serves the app and runs workflows. With separate workers or more than one container, you need an external Redis with persistence (AOF) and `maxmemory-policy` set to `noeviction`, so every container shares the same queues.
</details>

<details id="tj-dropdown">
<summary>What happens to workflows that are running when I migrate?</summary>

Runs in progress in Temporal aren't moved over. Let them finish, or cancel them, before you migrate. Schedules start again on BullMQ as normal.
</details>

<details id="tj-dropdown">
<summary>Can I run Temporal and BullMQ at the same time?</summary>

No. ToolJet uses one workflow engine at a time, and versions from v3.20.37-LTS use BullMQ.
</details>

<details id="tj-dropdown">
<summary>How do I monitor workflow performance?</summary>

Use the ToolJet logs for each job's details, your Redis metrics for queue length and throughput, and the workflow's run history in ToolJet.
</details>

<details id="tj-dropdown">
<summary>Which Redis version do I need?</summary>

Redis 6 or later. Redis 7 is recommended.
</details>
