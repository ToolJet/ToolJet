---
id: db-upgrade
title: Database Upgrade Process
slug: /setup/postgresql-13-16/aws/db-upgrade/
---

import { PgPlan } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

These are the steps to upgrade your production RDS instance, once you've [tried them on a copy](/docs/setup/postgresql-13-16/aws/overview/#phase-1-production-database-snapshot-and-clone-testing). ToolJet can't reach the database while it upgrades, so do this in your maintenance window.

Enter your names, and copy the commands, or follow the console steps below:

<PgPlan cloud="aws" mode="production" />

## Step 1: Prepare for the Upgrade {#step-1-prepare-for-upgrade}

<Anchors ids="using-aws-console using-aws-cli" />

Snapshot your PostgreSQL 13 database, so you can restore it if you need to:

1. Go to **RDS Console** → **Databases**.
2. Select your PostgreSQL 13 instance.
3. Click **Actions** → **Take snapshot**.
4. Name the snapshot, such as `pre-upgrade-snapshot-YYYYMMDD`.
5. Click **Take snapshot**, and wait until its status is **Available**.

## Step 2: Upgrade RDS PostgreSQL to 16.9 {#step-2-upgrade-rds-postgresql-to-169}

<Anchors ids="using-aws-console-recommended using-aws-cli-1" />

1. In **RDS Console** → **Databases**, select your PostgreSQL 13 instance, and click **Modify**.
2. Under **Engine options**, set **Engine version** to `16.9`.
3. If the instance uses a custom parameter group, choose one made for PostgreSQL 16. With the default one, RDS uses the PostgreSQL 16 default.
4. Under **Scheduling of modifications**, choose **Apply immediately**, or **Apply during the next scheduled maintenance window**.
5. Click **Continue**, check the summary, and click **Modify DB instance**.
6. Wait while the status shows **Upgrading**. Depending on the size of the database, it takes 10 to 30 minutes. When the status is **Available** again, the instance runs PostgreSQL 16.9.

:::note
With the AWS CLI, a major version upgrade needs `--allow-major-version-upgrade`, as in the commands above. Without it, RDS refuses the change.
:::

## Step 3: Connect ToolJet over SSL {#step-3-download-required-ssl-certificate}

PostgreSQL 16 on RDS expects SSL, so set `PGSSLMODE=require` and `NODE_EXTRA_CA_CERTS` on ToolJet. You don't need to download the RDS certificate bundle: the ToolJet image includes it at `/home/appuser/certs/global-bundle.pem`, and refreshes it each time it starts. On the ToolJet AMI, `setup_app` saves it at `/home/ubuntu/certs/global-bundle.pem`.

Follow the page for your deployment: [Docker](/docs/setup/postgresql-13-16/aws/deployment/docker/), [AMI](/docs/setup/postgresql-13-16/aws/deployment/ami/), [ECS](/docs/setup/postgresql-13-16/aws/deployment/ecs/) or [EKS](/docs/setup/postgresql-13-16/aws/deployment/eks/).

To test the connection from your own computer with `psql`, download the bundle there:

```bash
curl -O https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem
head -1 global-bundle.pem   # -----BEGIN CERTIFICATE-----
```

## Step 4: Refresh the Statistics {#refresh-statistics}

A major upgrade doesn't carry over the query planner's statistics. Until you refresh them, some queries can be slow. Run `ANALYZE` in both of ToolJet's databases:

```bash
psql "host=<endpoint> dbname=<PG_DB> user=<user> sslmode=require" -c "ANALYZE;"
psql "host=<endpoint> dbname=<TOOLJET_DB> user=<user> sslmode=require" -c "ANALYZE;"
```
