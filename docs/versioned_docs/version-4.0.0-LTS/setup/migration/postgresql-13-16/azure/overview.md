---
id: overview
title: Azure PostgreSQL 13 to 16 Upgrade
slug: /setup/postgresql-13-16/azure/overview/
---

import { PgPlan, Checklist, Steps, StartCheck } from '@site/src/components/DeployOverview';

PostgreSQL 13 reached its end of life in November 2025, so it no longer gets security fixes. This guide upgrades your Azure Database for PostgreSQL flexible server from version 13 to 16, and checks ToolJet's connection to it, on Azure Kubernetes Service (AKS) or Azure Container Apps. You try the upgrade on a copy first, so production keeps running until you know it works.

:::info What changes for ToolJet
Very little. Azure Database for PostgreSQL requires every connection to use TLS, so ToolJet already connects with `PGSSLMODE=require`, and Azure's certificates are ones Node.js already trusts. The upgrade keeps the server's name, so ToolJet's connection settings stay the same. The [deployment pages](/docs/setup/postgresql-13-16/azure/deployment/aks/) show how to check them.
:::

## Before You Begin {#pre-requisites}

- ToolJet running on Azure Database for PostgreSQL flexible server, version 13.
- Permission to restore and upgrade the server, through Azure role-based access control, and to change your ToolJet deployment.
- The [Azure CLI](https://learn.microsoft.com/en-us/cli/azure/install-azure-cli), if you want to use the commands below instead of the portal.

## The Upgrade Plan {#critical-safety-measures-and-testing-strategy}

<Steps items={[
  ['Test on a copy', 'Restore production as a new server, and upgrade the copy.'],
  ['Try ToolJet on it', 'Point a staging ToolJet at the copy, and check everything works.'],
  ['Upgrade production', 'In a planned window, upgrade production the same way.'],
]} />

### Phase 1: Test the Upgrade on a Copy {#phase-1-production-database-point-in-time-restore-testing}

Enter your names, and copy the commands. They restore production as a new test server, as it is now or at the time you enter, and upgrade the test server to PostgreSQL 16. Production isn't touched.

<PgPlan cloud="azure" mode="test" />

<details id="tj-dropdown">
<summary>Do it in the Azure portal instead</summary>

1. **Restore a copy.** In **Azure Database for PostgreSQL flexible server**, select your PostgreSQL 13 server, and click **Restore**. Choose a restore point, name the new server, for example `production-pg13-test-restore`, and keep it in the same virtual network as production. Click **Review + create**, then **Create**. It takes 10 to 30 minutes, depending on the size of the database.
2. **Upgrade the copy.** Once the test server is **Available**, open its **Overview**, and click **Upgrade**. Choose **PostgreSQL 16**, read the notes, and click **Upgrade**. The status shows **Updating** for 15 to 45 minutes. When it's done, the server's version shows `16`. For the details, see Microsoft's [major version upgrade guide](https://learn.microsoft.com/en-us/azure/postgresql/flexible-server/how-to-perform-major-version-upgrade).

</details>

#### Extensions on a New Server {#extensions-on-a-new-server}

A restored server keeps the allowed extensions of the one it came from. If you test on a **new** server instead, allow the extensions ToolJet creates, `citext` and `pgcrypto`, before ToolJet starts. In the portal, go to **Settings** → **Server parameters**, find **azure.extensions**, add them, and save. Or:

```bash
az postgres flexible-server parameter set \
  --resource-group <resource-group> \
  --server-name <server> \
  --name azure.extensions \
  --value "citext,pgcrypto"
```

### Phase 2: Test ToolJet on Staging {#phase-2-staging-environment-testing}

:::warning
Test the upgraded copy with a staging ToolJet before you upgrade production. The upgrade can't be undone.
:::

1. **Deploy a staging ToolJet** the way you deploy production, and point it at the test server, such as `production-pg13-test-restore.postgres.database.azure.com`, with `PGSSLMODE=require`.
2. **Check that ToolJet starts**, with no SSL errors in its logs:
   <StartCheck platforms={['kube', 'azure-container']} />
3. **Test the features you rely on**, with realistic amounts of data, and keep an eye on response times and memory:

<Checklist id="pg16-azure-staging" title="Test on staging" items={[
  ['login', 'Sign in, with every sign-in method you use'],
  ['workspaces', 'Open and create workspaces'],
  ['build', 'Build and edit apps'],
  ['sources', 'Connect to data sources, and run queries'],
  ['tjdb', 'Open ToolJet Database tables'],
  ['users', 'Manage users and permissions'],
  ['release', 'Release and share apps'],
  ['workflows', 'Run workflows'],
  ['api', 'Call the API, if you use it'],
  ['files', 'Upload and download files'],
  ['email', 'Send email, if you set it up'],
]} />

### Phase 3: Plan the Production Upgrade {#phase-3-production-upgrade-planning}

Write down what you tested, how long the upgrade took, and anything you had to change. Then plan a maintenance window:

| Step | Typical time |
|:--|:--|
| Upgrade the database | 15 to 45 minutes, depending on its size |
| Change ToolJet's settings, if needed | 5 to 10 minutes |
| Check the SSL connection | About 5 minutes |
| Test and verify | 10 to 15 minutes |
| **Total downtime** | **35 to 75 minutes** |

### Phase 4: Upgrade Production {#phase-4-production-upgrade-execution}

1. **Tell everyone who uses ToolJet** about the maintenance window, well in advance, and how to reach you during it.
2. **Upgrade production** with the same steps you tested: follow the [Database Upgrade Process](/docs/setup/postgresql-13-16/azure/db-upgrade/), then check your deployment page.

## Additional Safety Measures {#additional-safety-measures}

### Rollback Strategy {#rollback-strategy}

:::warning
Azure can't revert a major version upgrade automatically. Plan how you'd go back **before** you upgrade.
:::

The upgrade takes a backup just before it starts. To go back, restore the server to a point in time before the upgrade, as a **new** PostgreSQL 13 server, and point ToolJet's `PG_HOST`, and `TOOLJET_DB_HOST` if it's the same database, at it. Note the exact time you start the upgrade, so you know which point to restore.

```bash
az postgres flexible-server restore \
  --resource-group <resource-group> \
  --name tooljet-db-pg13-restored \
  --source-server <server> \
  --restore-time "<a time before the upgrade, in UTC>"
```

### Post-Upgrade Monitoring {#post-upgrade-monitoring}

- **In the Azure portal**, open your server's **Monitoring** metrics, and watch **CPU percent**, **Memory percent**, **Active connections**, IOPS and network traffic.
- **In ToolJet's logs**, look for database or SSL errors, especially in the first hours.
- **Refresh the query planner's statistics.** A major upgrade doesn't carry them over, so run `ANALYZE` in both databases:
  ```bash
  psql "host=<server>.postgres.database.azure.com dbname=<PG_DB> user=<user> sslmode=require" -c "ANALYZE;"
  psql "host=<server>.postgres.database.azure.com dbname=<TOOLJET_DB> user=<user> sslmode=require" -c "ANALYZE;"
  ```

### Cleanup After a Successful Upgrade {#cleanup-after-successful-upgrade}

After a week or two of stable running:

1. **Delete the test server:**
   ```bash
   az postgres flexible-server delete --resource-group <resource-group> --name <test-server>
   ```
2. **Review backup retention**, so automated backups are kept for as long as you need.
