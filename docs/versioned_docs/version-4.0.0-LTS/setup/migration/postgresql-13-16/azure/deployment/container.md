---
id: container
title: Azure Container Apps
slug: /setup/postgresql-13-16/azure/deployment/container/
---

import { PgConnect } from '@site/src/components/DeployOverview';

The upgrade keeps your server's name, so ToolJet's connection settings stay the same. Make sure the ToolJet container connects with `PGSSLMODE=require`, which Azure needs. If you set ToolJet up with [Azure Container Apps](/docs/setup/azure-container), it's already there.

<PgConnect cloud="azure" platform="azure-container" />

### Important Environment Variables for PostgreSQL 16 {#important-environment-variables-for-postgresql-16}

Check these environment variables on the ToolJet container, in your container app's **Containers** settings:

| Variable | Value |
|:--|:--|
| `PG_HOST` | `<server>.postgres.database.azure.com` |
| `PG_PORT` | `5432` |
| `PG_DB` | Your application database |
| `PG_USER` | Your database user |
| `PG_PASS` | Your password, kept as a secret |
| `PGSSLMODE` | `require` |

:::warning
Azure Database for PostgreSQL accepts only encrypted connections, so `PGSSLMODE=require` is needed. Without it, ToolJet can't connect.
:::

Changing a variable creates a new revision of the app, which restarts the containers with the new settings.

### Verification {#verification}

Check that ToolJet started, in the ToolJet container's logs, and that it answers its health check:

```bash
az containerapp logs show --name <your-app> --resource-group <your-resource-group> \
  --container <tooljet-container> --tail 300 | grep "TOOLJET APPLICATION STARTED SUCCESSFULLY"
curl https://<your-app-address>/api/health
```

If ToolJet doesn't start, see [Verification and Troubleshooting](/docs/setup/postgresql-13-16/azure/verification/).
