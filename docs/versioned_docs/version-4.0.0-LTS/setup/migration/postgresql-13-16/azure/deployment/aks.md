---
id: aks
title: Azure Kubernetes Service (AKS)
slug: /setup/postgresql-13-16/azure/deployment/aks/
---

import { PgConnect } from '@site/src/components/DeployOverview';

The upgrade keeps your server's name, so ToolJet's connection settings stay the same. Make sure ToolJet connects with `PGSSLMODE=require`, which Azure needs. If you set ToolJet up with [Kubernetes (AKS)](/docs/setup/kubernetes-aks), it's already there. Choose how you deployed:

<PgConnect cloud="azure" platform="kubernetes-aks" />

### Important Environment Variables for PostgreSQL 16 {#important-environment-variables-for-postgresql-16}

ToolJet reads its database settings from the `tooljet-server` Secret. Check these values under `stringData` in `tooljet-secret.yaml`:

```yaml
stringData:
  PG_HOST: "<server>.postgres.database.azure.com"
  PG_PORT: "5432"
  PG_DB: "<database>"
  PG_USER: "<user>"
  PG_PASS: "<password>"
  PGSSLMODE: "require"
```

:::warning
Azure Database for PostgreSQL accepts only encrypted connections, so `PGSSLMODE=require` is needed. Without it, ToolJet can't connect.
:::

If you change the Secret, apply it and restart the pods, as above. Pods read the Secret only when they start.

### Verification {#verification}

Check that ToolJet started, and that the database runs PostgreSQL 16:

```bash
kubectl logs deployment/tooljet | grep "TOOLJET APPLICATION STARTED SUCCESSFULLY"
psql "host=<server>.postgres.database.azure.com dbname=<database> user=<user> sslmode=require" -c "SELECT version();"
```

If ToolJet doesn't start, see [Verification and Troubleshooting](/docs/setup/postgresql-13-16/azure/verification/).
