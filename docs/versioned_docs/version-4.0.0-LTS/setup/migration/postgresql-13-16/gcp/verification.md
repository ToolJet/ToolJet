---
id: verification
title: Verification and Troubleshooting
slug: /setup/postgresql-13-16/gcp/verification/
---

import { StartCheck, Symptoms, Symptom } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

## Verification Steps {#verification-steps}

<Anchors ids="docker-on-gce gke cloud-run" />

When ToolJet connects to the upgraded database and finishes starting, it logs `TOOLJET APPLICATION STARTED SUCCESSFULLY`. Choose where you run ToolJet, and look for that line:

<StartCheck platforms={['docker', 'kube', 'google-cloud-run']} />

### Database Version Verification {#database-version-verification}

```bash
gcloud sql instances describe <instance> --format="value(databaseVersion)"
```

It should show `POSTGRES_16`.

## Common Issues and Solutions {#common-issues-and-solutions}

<Anchors ids="certificate-not-found ssl-connection-errors cloud-sql-connection-timeout issue-authentication-errors" />

Choose what you see:

<Symptoms>

<Symptom title="The connection times out" error="Timeout, or connection refused">

ToolJet can't reach the instance.

1. Make sure the instance is **Runnable**, and the upgrade has finished.
2. With a private IP, check that ToolJet's network reaches the instance's VPC network. With a public IP, check the instance's authorized networks.
3. Check your VPC firewall rules for port `5432`.
4. Check that `PG_HOST` is still the instance's IP address.

</Symptom>

<Symptom title="The password is rejected" error="password authentication failed for user">

1. Check `PG_USER` and `PG_PASS`, and `TOOLJET_DB_USER` and `TOOLJET_DB_PASS`.
2. Check that the user exists, and can reach both databases.
3. Check the database names.
4. Try the same credentials from Cloud Shell, as below.

</Symptom>

<Symptom title="The instance requires SSL" error="no pg_hba.conf entry for host … no encryption">

The instance accepts only SSL connections, and ToolJet connected without SSL. Connect through the [Cloud SQL Auth Proxy](https://cloud.google.com/sql/docs/postgres/sql-proxy), which encrypts the connection for you, or let the instance accept connections without SSL from ToolJet's private network.

<!-- TODO verify: the supported way for ToolJet to connect to a Cloud SQL instance that accepts only SSL connections -->

</Symptom>

<Symptom title="ToolJet doesn't trust the certificate" error="self-signed certificate in certificate chain">

ToolJet connected over SSL, but doesn't trust the instance's own certificate authority. Don't turn off certificate checks with `NODE_TLS_REJECT_UNAUTHORIZED=0`: it turns them off for every connection ToolJet makes. Use the [Cloud SQL Auth Proxy](https://cloud.google.com/sql/docs/postgres/sql-proxy) instead.

</Symptom>

</Symptoms>

## Manual Connection Testing {#manual-connection-testing}

From Cloud Shell:

```bash
gcloud sql connect <instance> --user=<user> --database=<database>
```

From a machine that can reach the instance's IP address:

```bash
psql "host=<instance-ip> port=5432 dbname=<database> user=<user>" -c "SELECT version();"
```

Through the Cloud SQL Auth Proxy, on your own computer:

```bash
./cloud-sql-proxy <project>:<region>:<instance> &
psql "host=127.0.0.1 port=5432 dbname=<database> user=<user>" -c "SELECT version();"
```
