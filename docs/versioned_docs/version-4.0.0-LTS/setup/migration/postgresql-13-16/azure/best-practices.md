---
id: best-practices
title: Best Practices and Additional Resources
slug: /setup/postgresql-13-16/azure/best-practices/
---

import { Checklist } from '@site/src/components/DeployOverview';

## Post-Upgrade Checklist {#post-upgrade-checklist}

<Checklist id="pg16-azure-done" title="After the upgrade" items={[
  ['upgraded', 'The server runs PostgreSQL 16'],
  ['sslmode', '`PGSSLMODE=require` is set on ToolJet, and on every worker'],
  ['started', 'ToolJet starts, with no SSL errors in its logs'],
  ['works', 'Apps, queries, ToolJet Database and workflows work'],
  ['analyze', '`ANALYZE` has run in both databases', '/docs/setup/postgresql-13-16/azure/db-upgrade/#refresh-statistics'],
  ['performance', 'Response times are as good as before, or better'],
  ['backups', 'Backups are in place, and you know how to restore one'],
  ['monitoring', 'Monitoring and alerts point at the upgraded server'],
  ['notes', 'Your team’s runbooks mention PostgreSQL 16'],
]} />

## Security Best Practices {#security-best-practices}

1. **Keep `PGSSLMODE=require`** for every connection to Azure Database for PostgreSQL.
2. **Keep secrets in a vault.** Store database passwords in Azure Key Vault, or as Kubernetes or Container Apps secrets, not in plain configuration.
3. **Turn on audit logging** on the server, to see who connects and what changes.
4. **Use private access.** Put the server in a virtual network, or behind a private endpoint, where you can.
5. **Watch the logs** for connection and SSL errors.
6. **Encrypt backups.** Azure encrypts them by default.
7. **Use Microsoft Entra ID authentication** where you can, instead of passwords.
8. **Limit who can manage the server**, with Azure role-based access control.

## Additional Resources {#additional-resources}

- [Azure Database for PostgreSQL documentation](https://learn.microsoft.com/en-us/azure/postgresql/)
- [Major version upgrades](https://learn.microsoft.com/en-us/azure/postgresql/flexible-server/how-to-perform-major-version-upgrade)
- [Secure connectivity with TLS](https://learn.microsoft.com/en-us/azure/postgresql/flexible-server/concepts-networking-ssl-tls)
- [ToolJet environment variables](/docs/setup/env-vars)
- [ToolJet on AKS](/docs/setup/kubernetes-aks) and [ToolJet on Azure Container Apps](/docs/setup/azure-container)

:::note
ToolJet needs `PGSSLMODE=require` to connect to Azure Database for PostgreSQL. Set it on every ToolJet container, including workers.
:::
