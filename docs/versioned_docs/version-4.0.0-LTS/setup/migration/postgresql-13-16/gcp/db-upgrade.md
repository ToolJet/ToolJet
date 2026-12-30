---
id: db-upgrade
title: Database Upgrade Process
slug: /setup/postgresql-13-16/gcp/db-upgrade/
---

import { PgPlan } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

These are the steps to upgrade your production instance, once you've [tried them on a clone](/docs/setup/postgresql-13-16/gcp/overview/#phase-1-production-database-clone-testing). ToolJet can't reach the database while it upgrades, so do this in your maintenance window.

Enter your instance's name, and copy the commands, or follow the console steps below:

<PgPlan cloud="gcp" mode="production" />

## Step 1: Prepare for the Upgrade {#step-1-prepare-for-upgrade}

<Anchors ids="using-google-cloud-console using-gcloud-cli" />

Make sure automated backups and point-in-time recovery are on, and take a backup of your own:

1. In **Cloud SQL** → **Instances**, select your PostgreSQL 13 instance, and click **Edit**.
2. Under **Data protection**, turn on **Automated backups** and **Point-in-time recovery**.
3. Click **Save**.

Or, with the gcloud CLI:

```bash
gcloud sql instances patch <instance> \
  --backup-start-time=03:00 \
  --enable-point-in-time-recovery
```

## Step 2: Upgrade Cloud SQL PostgreSQL to 16 {#step-2-upgrade-cloud-sql-postgresql-to-16}

<Anchors ids="using-google-cloud-console-recommended using-gcloud-cli-1" />

1. In **Cloud SQL** → **Instances**, open your PostgreSQL 13 instance.
2. Click **Upgrade** next to **Database version upgrades are available**, or click **Edit**, then **Go to upgrade page**.
3. Under **Database version to upgrade**, choose **PostgreSQL 16**, and click **Continue**.
4. Review the summary. Cloud SQL takes a backup before it upgrades. Click **Upgrade instance**.
5. Wait while the instance shows **Maintenance**. Depending on the size of the database, it takes 15 to 45 minutes. When it's **Runnable** again, **Database version** shows PostgreSQL 16.

## Step 3: SSL Certificates {#step-3-ssl-certificate-configuration-optional}

The upgrade doesn't change how ToolJet connects, so you don't need any certificates for it. If you've set the instance to accept only SSL connections, ToolJet needs a way to trust the instance's own certificate authority: the [Cloud SQL Auth Proxy](https://cloud.google.com/sql/docs/postgres/sql-proxy) handles this for you.

<!-- TODO verify: how ToolJet connects to a Cloud SQL instance that accepts only SSL connections -->

To test the connection with `psql` over SSL, download the instance's server certificate:

```bash
gcloud sql instances describe <instance> \
  --format="value(serverCaCert.cert)" > server-ca.pem
head -1 server-ca.pem   # -----BEGIN CERTIFICATE-----
```

## Step 4: Refresh the Statistics {#refresh-statistics}

A major upgrade doesn't carry over the query planner's statistics, and Cloud SQL reminds you to refresh them. Until you do, some queries can be slow. Run `ANALYZE` in both of ToolJet's databases:

```bash
psql "host=<instance-ip> dbname=<PG_DB> user=<user>" -c "ANALYZE;"
psql "host=<instance-ip> dbname=<TOOLJET_DB> user=<user>" -c "ANALYZE;"
```
