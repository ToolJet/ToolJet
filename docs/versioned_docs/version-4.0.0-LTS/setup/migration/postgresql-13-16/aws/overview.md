---
id: overview
title: AWS PostgreSQL 13 to 16.9 Upgrade
slug: /setup/postgresql-13-16/aws/overview/
---

import { PgPlan, Checklist, Steps, StartCheck } from '@site/src/components/DeployOverview';

PostgreSQL 13 reached its end of life in November 2025, so it no longer gets security fixes. This guide upgrades your Amazon RDS for PostgreSQL 13 database to 16.9, and sets up ToolJet's connection to it, on Docker, AWS AMI, AWS ECS or Amazon EKS. You try the upgrade on a copy first, so production keeps running until you know it works.

:::info What changes for ToolJet
RDS turns on `rds.force_ssl` by default for PostgreSQL 15 and later. With a PostgreSQL 16 parameter group, RDS refuses connections that don't use SSL. ToolJet then needs two variables: `PGSSLMODE=require`, and `NODE_EXTRA_CA_CERTS` pointing at the RDS certificate bundle, which the ToolJet image already includes. Each [deployment page](/docs/setup/postgresql-13-16/aws/deployment/docker/) shows where to set them.
:::

## Before You Begin {#pre-requisites}

- ToolJet running on Amazon RDS for PostgreSQL 13.
- Permission to snapshot, restore and modify RDS instances, and to change your ToolJet deployment.
- The [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html), if you want to use the commands below instead of the console.

## The Upgrade Plan {#critical-safety-measures-and-testing-strategy}

<Steps items={[
  ['Test on a copy', 'Snapshot production, restore it as a copy, and upgrade the copy.'],
  ['Try ToolJet on it', 'Point a staging ToolJet at the copy, and check everything works.'],
  ['Upgrade production', 'In a planned window, upgrade production the same way.'],
]} />

### Phase 1: Test the Upgrade on a Copy {#phase-1-production-database-snapshot-and-clone-testing}

Enter your names, and copy the commands. They snapshot production, restore the snapshot as a private test instance, and upgrade the test instance to PostgreSQL 16.9. Production isn't touched.

<PgPlan cloud="aws" mode="test" />

<details id="tj-dropdown">
<summary>Do it in the AWS Console instead</summary>

1. **Snapshot production.** In **RDS Console** → **Databases**, select your PostgreSQL 13 instance, and click **Actions** → **Take snapshot**. Name it, for example `production-pg13-snapshot-YYYYMMDD-HHMM`, and wait until its status is **Available**, usually 5 to 15 minutes.
2. **Restore a copy.** In **Snapshots**, select the snapshot, and click **Actions** → **Restore snapshot**. Name the instance, for example `test-db-pg13-clone`, and use the same instance class, availability zone and VPC security groups as production, with **Public access** set to **No**. Click **Restore DB instance**, and wait until it's **Available**, usually 10 to 20 minutes.
3. **Upgrade the copy.** Select the test instance, and click **Modify**. Under **Engine options**, set **Engine version** to `16.9`. If you use a custom parameter group, choose one for PostgreSQL 16. Under **Scheduling of modifications**, choose **Apply immediately**, then click **Continue** and **Modify DB instance**. The upgrade takes 15 to 30 minutes. When it's done, **Engine version** shows `16.9`.

</details>

### Phase 2: Test ToolJet on Staging {#phase-2-staging-environment-testing}

1. **Deploy a staging ToolJet** the way you deploy production, and point it at the test copy's endpoint, such as `test-db-pg13-clone.xxxxxxxxxx.us-east-1.rds.amazonaws.com`.
2. **Set up SSL**, as on your deployment page: [Docker](/docs/setup/postgresql-13-16/aws/deployment/docker/), [AMI](/docs/setup/postgresql-13-16/aws/deployment/ami/), [ECS](/docs/setup/postgresql-13-16/aws/deployment/ecs/) or [EKS](/docs/setup/postgresql-13-16/aws/deployment/eks/).
3. **Check that ToolJet starts**, with no SSL errors in its logs:
   <StartCheck platforms={['docker', 'ami', 'ecs', 'kube']} />
4. **Test the features you rely on**, and keep an eye on response times and memory:

<Checklist id="pg16-aws-staging" title="Test on staging" items={[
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

Write down what you tested, how long the upgrade took, and anything you had to change. Then plan a maintenance window. Most upgrades fit in under an hour:

| Step | Typical time |
|:--|:--|
| Upgrade the database | 15 to 30 minutes |
| Change ToolJet's settings | 5 to 10 minutes |
| Set up SSL | About 5 minutes |
| Test and verify | 10 to 15 minutes |
| **Total downtime** | **35 to 60 minutes** |

### Phase 4: Upgrade Production {#phase-4-production-upgrade-execution}

1. **Tell everyone who uses ToolJet** about the downtime, well in advance.
2. **Upgrade production** with the same steps you tested: follow the [Database Upgrade Process](/docs/setup/postgresql-13-16/aws/db-upgrade/), then your deployment page.

## Additional Safety Measures {#additional-safety-measures}

### Rollback Strategy {#rollback-strategy}

RDS can't take an instance back to an earlier major version. To go back, restore the snapshot you took before the upgrade to a **new** PostgreSQL 13 instance, and point ToolJet's `PG_HOST`, and `TOOLJET_DB_HOST` if it's the same database, at it. When backups are turned on, RDS also takes a snapshot of its own just before the upgrade.

```bash
aws rds restore-db-instance-from-db-snapshot \
  --db-instance-identifier tooljet-db-pg13-restored \
  --db-snapshot-identifier <your-pre-upgrade-snapshot>
```

### Post-Upgrade Monitoring {#post-upgrade-monitoring}

- **In the RDS console**, open your instance's **Monitoring** tab, and watch **Database connections**, **CPU utilization**, **Read/Write IOPS** and failed connections.
- **In ToolJet's logs**, look for database or SSL errors, especially in the first hours.
- **Refresh the query planner's statistics.** A major upgrade doesn't carry them over, so queries can be slow until you run `ANALYZE` in both databases:
  ```bash
  psql "host=<endpoint> dbname=<PG_DB> user=<user> sslmode=require" -c "ANALYZE;"
  psql "host=<endpoint> dbname=<TOOLJET_DB> user=<user> sslmode=require" -c "ANALYZE;"
  ```

### Cleanup After a Successful Upgrade {#cleanup-after-successful-upgrade}

After a week or two of stable running:

- **Delete the test copy**, in **RDS Console**, or with `aws rds delete-db-instance --db-instance-identifier <test-copy> --skip-final-snapshot`.
- **Keep the pre-upgrade snapshot** for disaster recovery, for as long as your retention policy says.
