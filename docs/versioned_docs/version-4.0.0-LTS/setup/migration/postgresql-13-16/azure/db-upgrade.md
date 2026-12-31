---
id: db-upgrade
title: Database Upgrade Process
slug: /setup/postgresql-13-16/azure/db-upgrade/
---

import { PgPlan } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

These are the steps to upgrade your production server, once you've [tried them on a copy](/docs/setup/postgresql-13-16/azure/overview/#phase-1-production-database-point-in-time-restore-testing). The server stops while it upgrades, so ToolJet can't reach it: do this in your maintenance window.

Enter your names, and copy the commands, or follow the portal steps below:

<PgPlan cloud="azure" mode="production" />

## Step 1: Prepare for the Upgrade {#step-1-prepare-for-upgrade}

<Anchors ids="using-azure-portal using-azure-cli" />

Make sure you have recent backups you can restore from:

1. In **Azure Database for PostgreSQL flexible server**, select your PostgreSQL 13 server.
2. Go to **Settings** → **Backup and restore**.
3. Check the backup retention period. Between 7 and 35 days is a good range.
4. Check that recent backups exist, and note when the next one runs.

The upgrade also takes a backup of its own just before it starts. Note the time you begin, in case you need to restore to a point before it.

## Step 2: Upgrade Azure PostgreSQL to 16 {#step-2-upgrade-azure-postgresql-to-16}

<Anchors ids="using-azure-portal-recommended using-azure-cli-1" />

1. Select your PostgreSQL 13 server, and check that its status is **Available**, with no maintenance running.
2. On its **Overview**, click **Upgrade**.
3. Choose **PostgreSQL 16** as the target version, and read the notes:
   - The upgrade can't be undone.
   - The server keeps its name, so connection strings stay the same.
   - The server gets the newest supported minor version.
4. Click **Upgrade**.
5. Wait while the status shows **Updating**. Depending on the size of the database, it takes 15 to 45 minutes. When the status is **Available** again, the version shows `16`.

## Step 3: SSL Configuration {#step-3-ssl-configuration-required}

Azure Database for PostgreSQL requires every connection to use TLS. ToolJet needs `PGSSLMODE=require` for that, which it should already have. Azure's certificates are ones Node.js already trusts, so you don't need a certificate file. To check the setting, see your deployment page: [AKS](/docs/setup/postgresql-13-16/azure/deployment/aks/) or [Azure Container Apps](/docs/setup/postgresql-13-16/azure/deployment/container/).

## Step 4: Refresh the Statistics {#refresh-statistics}

A major upgrade doesn't carry over the query planner's statistics. Until you refresh them, some queries can be slow. Run `ANALYZE` in both of ToolJet's databases:

```bash
psql "host=<server>.postgres.database.azure.com dbname=<PG_DB> user=<user> sslmode=require" -c "ANALYZE;"
psql "host=<server>.postgres.database.azure.com dbname=<TOOLJET_DB> user=<user> sslmode=require" -c "ANALYZE;"
```
