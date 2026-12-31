---
id: verification
title: Verification and Troubleshooting
slug: /setup/postgresql-13-16/azure/verification/
---

import { StartCheck, Symptoms, Symptom } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

## Verification Steps {#verification-steps}

<Anchors ids="aks azure-container-instances" />

When ToolJet connects to the upgraded database and finishes starting, it logs `TOOLJET APPLICATION STARTED SUCCESSFULLY`. Choose where you run ToolJet, and look for that line:

<StartCheck platforms={['kube', 'azure-container']} />

### Database Version Verification {#database-version-verification}

```bash
psql "host=<server>.postgres.database.azure.com dbname=<database> user=<user> sslmode=require" -c "SELECT version();"
```

It should show PostgreSQL 16.

## Common Issues and Solutions {#common-issues-and-solutions}

<Anchors ids="ssl-connection-required authentication-errors network-connectivity container-startup-failures" />

Choose what you see:

<Symptoms>

<Symptom title="Azure refuses the connection" error="no pg_hba.conf entry for host … no encryption">

Azure accepts only encrypted connections, and ToolJet connected without SSL.

1. Set `PGSSLMODE=require` on the ToolJet container, and on every worker.
2. Restart ToolJet, or deploy a new revision, so it reads the value.

</Symptom>

<Symptom title="The password is rejected" error="password authentication failed for user">

1. Check `PG_USER` and `PG_PASS`, and `TOOLJET_DB_USER` and `TOOLJET_DB_PASS`.
2. Check that the user exists, and can reach both databases.
3. Check the database names.
4. Try the same credentials from Azure Cloud Shell, as below.

</Symptom>

<Symptom title="The connection times out" error="Timeout, or connection refused">

1. Check the server's firewall rules, or, with private access, the virtual network and subnet.
2. Check the network security group rules between ToolJet and the server.
3. Make sure the server's status is **Available**.

</Symptom>

<Symptom title="ToolJet keeps restarting" error="Container restarts in a loop">

1. Read the container's logs for the first error.
2. Check that every required environment variable is set.
3. Give the container enough CPU and memory. See [System Requirements](/docs/setup/system-requirements).
4. Test the database connection on its own, as below.

</Symptom>

</Symptoms>

## Manual Connection Testing {#manual-connection-testing}

From Azure Cloud Shell:

```bash
az postgres flexible-server connect \
  --name <server> \
  --admin-user <user> \
  --database-name <database>
```

From your own computer, over SSL:

```bash
psql "host=<server>.postgres.database.azure.com port=5432 dbname=<database> user=<user> sslmode=require" \
  -c "SELECT version();"
```
