---
id: infra-level-rollback
title: Infra Level Rollback
---

import { RollbackPlanner, Steps } from '@site/src/components/DeployOverview';

An infra level rollback takes your ToolJet deployment back to the version it ran before an upgrade, at the infrastructure level: the image, and the database as it was. It's **not meant for general use**. Consider it only when the new version has a breaking change or a bug that stops people from working.

:::warning Talk to the ToolJet team first
Use an infra level rollback only as a **last resort**, after you've talked to the ToolJet team.
:::

## How a Rollback Works {#rollback-steps}

When the new version started, it updated your database for itself, so the older version needs the database as it was before the upgrade. That's why a rollback starts before the upgrade, with a snapshot, and why you restore the database before you start the older version.

<Steps items={[
  ['Before you upgrade', 'Snapshot the database, and note the version you run now.'],
  ['Stop and restore', 'Stop ToolJet, then restore the database from the snapshot.'],
  ['Start the old version', 'Point ToolJet at the restored database, and start the version you noted.'],
]} />

Choose where your database and ToolJet run, to see the commands for each step:

<RollbackPlanner />

## Take a Snapshot Before You Upgrade {#step-1-take-a-snapshot-of-your-database-instance}

Before you upgrade, snapshot your database instance, so you can restore it later. Also note the version you're upgrading from, so you know exactly which version to go back to.

:::info
If your database runs as a container next to ToolJet, rather than as a managed database, back it up with `pg_dump` instead, as in [Back Up and Restore](/docs/setup/docker#docker-backup-only-for-in-built-postgresql).
:::

On Amazon RDS:

1. Go to **RDS Console** → **Databases**.
2. Select your database instance.
3. Click **Actions** → **Take snapshot**.
   <img className="screenshot-full img-full" src="/img/setup/infra-level-rollback/take-snapshot-dropdown.png" alt="The RDS Actions menu, with Take snapshot" />
4. Enter a snapshot name, such as `pre-upgrade-snapshot-YYYYMMDD`.
5. Click **Take snapshot**.
   <img className="screenshot-full img-full" src="/img/setup/infra-level-rollback/snapshot-created.png" alt="The RDS snapshot, created" />

If `PG_DB` and `TOOLJET_DB` are on separate instances, snapshot each one.

## Stop ToolJet {#stop-tooljet}

To roll back, first stop ToolJet, and any workers, so nothing writes to the database while you restore it. The planner above has the command for your platform.

## Restore the Database from the Snapshot {#step-3-restore-the-database-from-the-snapshot}

On Amazon RDS, a snapshot restores to a **new** instance:

1. Go to **RDS Console** → **Snapshots**.
2. Select the snapshot you took before the upgrade.
3. Click **Actions** → **Restore snapshot**.
4. Set up the new instance, and click **Restore DB instance**.
5. When it's available, note its endpoint.

## Start the Previous Version {#step-2-roll-back-the-tooljet-deployment}

1. Point ToolJet at the restored database: set `PG_HOST`, and `TOOLJET_DB_HOST` and `PGRST_DB_URI` if they use it, to the new instance's endpoint.
2. Set the ToolJet image back to the version you noted. In Docker Compose, change the `image` of the `tooljet` service, and of `tooljet-worker`, if you have it:
   ```yaml
   image: tooljet/tooljet:v3.20.200-lts
   ```
   <img className="screenshot-full img-full" src="/img/setup/infra-level-rollback/rollback-compose-tag.png" alt="docker-compose.yaml, with the image set to a previous version" />
3. Start ToolJet. In Docker Compose:
   ```bash
   docker compose pull
   docker compose up -d
   ```
   On Kubernetes, set the previous image in your Deployment, and apply it with `kubectl apply -f <file>`.
