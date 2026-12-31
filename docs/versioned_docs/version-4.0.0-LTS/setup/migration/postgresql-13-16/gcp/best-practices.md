---
id: best-practices
title: Best Practices and Additional Resources
slug: /setup/postgresql-13-16/gcp/best-practices/
---

import { Checklist } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

## Post-Upgrade Checklist {#post-upgrade-checklist}

<Checklist id="pg16-gcp-done" title="After the upgrade" items={[
  ['upgraded', 'The instance runs PostgreSQL 16'],
  ['started', 'ToolJet starts, with no database errors in its logs'],
  ['works', 'Apps, queries, ToolJet Database and workflows work'],
  ['analyze', '`ANALYZE` has run in both databases', '/docs/setup/postgresql-13-16/gcp/db-upgrade/#refresh-statistics'],
  ['performance', 'Response times are as good as before, or better'],
  ['backups', 'Automated backups and point-in-time recovery are on'],
  ['monitoring', 'Monitoring and alerts point at the upgraded instance'],
  ['notes', 'Your team’s runbooks mention PostgreSQL 16'],
]} />

## Security Best Practices {#security-best-practices}

1. **Never turn off certificate checks.** Don't set `NODE_TLS_REJECT_UNAUTHORIZED=0`: it turns them off for every connection ToolJet makes.
2. **Use a private IP** for Cloud SQL where you can, so the database isn't on the internet.
3. **Consider the Cloud SQL Auth Proxy**, which encrypts connections and authenticates with IAM.
4. **Keep secrets in Secret Manager**, or as Kubernetes secrets, not in plain configuration.
5. **Turn on Cloud SQL audit logs**, to see who connects and what changes.
6. **Use IAM database authentication** where you can, instead of passwords.
7. **Watch the logs** for connection errors.
8. **Encrypt backups.** Google encrypts them by default.

## Performance and Monitoring {#performance-optimization}

<Anchors ids="cloud-sql-performance-settings monitoring-and-alerting" />

After the upgrade, run `ANALYZE` in both databases, as in [Refresh the Statistics](/docs/setup/postgresql-13-16/gcp/db-upgrade/#refresh-statistics). Then watch the instance's CPU, memory and connections in Cloud Monitoring for the first few days, and set an alert, for example when CPU stays above 80% for five minutes.

To find slow queries, turn on [Query Insights](https://cloud.google.com/sql/docs/postgres/using-query-insights) for the instance. Avoid logging every statement in production: it slows the database down and fills your logs.

## Additional Resources {#additional-resources}

- [Cloud SQL for PostgreSQL documentation](https://cloud.google.com/sql/docs/postgres)
- [Upgrade the database major version in place](https://cloud.google.com/sql/docs/postgres/upgrade-major-db-version-inplace)
- [Configure SSL/TLS certificates](https://cloud.google.com/sql/docs/postgres/configure-ssl-instance)
- [Cloud SQL Auth Proxy](https://cloud.google.com/sql/docs/postgres/sql-proxy)
- [ToolJet environment variables](/docs/setup/env-vars)
