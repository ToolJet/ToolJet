---
id: best-practices
title: Best Practices and Additional Resources
slug: /setup/postgresql-13-16/aws/best-practices/
---

import { Checklist } from '@site/src/components/DeployOverview';

## Post-Upgrade Checklist {#post-upgrade-checklist}

<Checklist id="pg16-aws-done" title="After the upgrade" items={[
  ['upgraded', 'The database runs PostgreSQL 16.9'],
  ['sslmode', '`PGSSLMODE=require` is set on ToolJet, and on every worker'],
  ['ca', '`NODE_EXTRA_CA_CERTS` points at the RDS certificate bundle'],
  ['started', 'ToolJet starts, with no SSL errors in its logs'],
  ['works', 'Apps, queries, ToolJet Database and workflows work'],
  ['analyze', '`ANALYZE` has run in both databases', '/docs/setup/postgresql-13-16/aws/db-upgrade/#refresh-statistics'],
  ['performance', 'Response times are as good as before, or better'],
  ['backups', 'Automated backups and the pre-upgrade snapshot are in place'],
]} />

## Security Best Practices {#security-best-practices}

1. **Never turn off certificate checks.** Don't set `NODE_TLS_REJECT_UNAUTHORIZED=0`: it turns off certificate checks for every connection ToolJet makes, not only the database.
2. **Keep `PGSSLMODE=require`.** ToolJet's server checks the database's certificate with `require` already. Avoid `verify-ca` and `verify-full`: the PostgREST that runs in the ToolJet container reads the same variable, and would look for a root certificate file it doesn't have.
3. **Let the bundle stay current.** The ToolJet image downloads the newest RDS bundle each time it starts, so it keeps up when AWS rotates its certificate authorities. If you mount your own copy, keep it up to date.
4. **Keep RDS private.** Turn off public access, and let only ToolJet's security group reach the database on port `5432`.
5. **Watch the logs.** Look out for SSL and connection errors after the upgrade, and after certificate rotations.

## Additional Resources {#additional-resources}

- [Upgrading the PostgreSQL DB engine for Amazon RDS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_UpgradeDBInstance.PostgreSQL.html)
- [Using SSL with a PostgreSQL DB instance](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL.Concepts.General.SSL.html)
- [Amazon RDS for PostgreSQL release notes](https://docs.aws.amazon.com/AmazonRDS/latest/PostgreSQLReleaseNotes/)
- [ToolJet environment variables](/docs/setup/env-vars)

:::note
ToolJet needs both `PGSSLMODE=require` and `NODE_EXTRA_CA_CERTS` to connect to PostgreSQL 16 on Amazon RDS. Set them on every ToolJet container, including workers.
:::
