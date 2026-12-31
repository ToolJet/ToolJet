---
id: overview
title: GCP PostgreSQL 13 to 16 Upgrade
slug: /setup/postgresql-13-16/gcp/overview/
---

import { PgPlan, Checklist, Steps, StartCheck } from '@site/src/components/DeployOverview';

PostgreSQL 13 reached its end of life in November 2025, so it no longer gets security fixes. This guide upgrades your Cloud SQL for PostgreSQL instance from version 13 to 16, and checks ToolJet's connection to it, with Docker on Compute Engine, Google Kubernetes Engine (GKE) or Cloud Run. You try the upgrade on a clone first, so production keeps running until you know it works.

:::info What changes for ToolJet
Cloud SQL upgrades the instance in place, so it keeps its connection details, and ToolJet keeps connecting the same way. You don't change ToolJet's settings, unless you also change how the instance accepts connections. The [deployment pages](/docs/setup/postgresql-13-16/gcp/deployment/docker/) show how to check that ToolJet is running.
:::

<!-- TODO verify: Cloud SQL in-place major version upgrade keeps the instance's IP addresses and SSL settings -->

## Before You Begin {#pre-requisites}

- ToolJet running on Cloud SQL for PostgreSQL 13.
- IAM permission to clone, back up and upgrade Cloud SQL instances, and to change your ToolJet deployment.
- The [Google Cloud CLI](https://cloud.google.com/sdk/docs/install), if you want to use the commands below instead of the console.

## The Upgrade Plan {#critical-safety-measures-and-testing-strategy}

<Steps items={[
  ['Test on a clone', 'Clone production, and upgrade the clone.'],
  ['Try ToolJet on it', 'Point a staging ToolJet at the clone, and check everything works.'],
  ['Upgrade production', 'In a planned window, upgrade production the same way.'],
]} />

### Phase 1: Test the Upgrade on a Clone {#phase-1-production-database-clone-testing}

Enter your names, and copy the commands. They clone production as a new instance, and upgrade the clone to PostgreSQL 16. Production isn't touched.

<PgPlan cloud="gcp" mode="test" />

<details id="tj-dropdown">
<summary>Do it in the Google Cloud console instead</summary>

1. **Clone production.** In **Cloud SQL**, select your PostgreSQL 13 instance, and click **Create clone**. Name the clone, for example `production-pg13-clone-test`, keep the same region and machine type, or a smaller one for testing, and click **Create clone**. It takes 10 to 30 minutes, depending on the size of the database.
2. **Upgrade the clone.** Select the clone, and click **Upgrade**, or **Edit** and then **Go to upgrade page**. Under **Database version to upgrade**, choose **PostgreSQL 16**, and click **Continue**. Review the summary, and click **Upgrade instance**. The instance shows **Maintenance** for 15 to 45 minutes. When it's done, **Database version** shows PostgreSQL 16.

</details>

### Phase 2: Test ToolJet on Staging {#phase-2-staging-environment-testing}

1. **Deploy a staging ToolJet** the way you deploy production, and point it at the clone's IP address.
2. **Check that ToolJet starts**, with no database errors in its logs:
   <StartCheck platforms={['docker', 'kube', 'google-cloud-run']} />
3. **Test the features you rely on**, with realistic amounts of data, and keep an eye on response times and memory:

<Checklist id="pg16-gcp-staging" title="Test on staging" items={[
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
| Test and verify | 10 to 15 minutes |
| **Total downtime** | **30 to 70 minutes** |

### Phase 4: Upgrade Production {#phase-4-production-upgrade-execution}

1. **Tell everyone who uses ToolJet** about the maintenance window, well in advance.
2. **Upgrade production** with the same steps you tested: follow the [Database Upgrade Process](/docs/setup/postgresql-13-16/gcp/db-upgrade/), then check your deployment page.

## Additional Safety Measures {#additional-safety-measures}

### Rollback Strategy {#rollback-strategy}

Cloud SQL backs the instance up before it upgrades, and you take a backup of your own too. To go back, restore one of these backups. Restoring onto the same instance replaces its data:

```bash
gcloud sql backups list --instance=<instance>
gcloud sql backups restore <BACKUP_ID> --restore-instance=<instance>
```

<!-- TODO verify: restoring a PostgreSQL 13 backup onto the upgraded instance returns it to PostgreSQL 13, or needs a new instance -->

### Post-Upgrade Monitoring {#post-upgrade-monitoring}

- **In the Google Cloud console**, open your instance's **Monitoring** charts, and watch CPU, memory, connections and disk I/O.
- **In ToolJet's logs**, look for database errors, especially in the first hours.
- **Refresh the query planner's statistics.** A major upgrade doesn't carry them over, so run `ANALYZE` in both databases:
  ```bash
  psql "host=<instance-ip> dbname=<PG_DB> user=<user>" -c "ANALYZE;"
  psql "host=<instance-ip> dbname=<TOOLJET_DB> user=<user>" -c "ANALYZE;"
  ```

### Cleanup After a Successful Upgrade {#cleanup-after-successful-upgrade}

After a week or two of stable running:

1. **Delete the clone:**
   ```bash
   gcloud sql instances delete <clone>
   ```
2. **Review backup retention**, so automated backups are kept for as long as you need:
   ```bash
   gcloud sql instances describe <instance> --format="value(settings.backupConfiguration)"
   ```
