---
id: verification
title: Verification and Troubleshooting
slug: /setup/postgresql-13-16/aws/verification/
---

import { StartCheck, Symptoms, Symptom } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

## Verification Steps {#verification-steps}

<Anchors ids="docker ami ecs kubernetes-eks" />

When ToolJet connects to the upgraded database and finishes starting, it logs `TOOLJET APPLICATION STARTED SUCCESSFULLY`. Choose where you run ToolJet, and look for that line:

<StartCheck platforms={['docker', 'ami', 'ecs', 'kube']} />

## Common Issues and Solutions {#common-issues-and-solutions}

<Anchors ids="certificate-not-found still-getting-ssl-errors database-connection-fails" />

Choose the error you see in ToolJet's logs:

<Symptoms>

<Symptom title="RDS refuses the connection" error="no pg_hba.conf entry for host … no encryption">

PostgreSQL 16 on RDS accepts only SSL connections, and ToolJet connected without SSL.

1. Set `PGSSLMODE=require` on ToolJet, and on every worker.
2. Restart ToolJet, so it reads the new value.

</Symptom>

<Symptom title="ToolJet doesn't trust the certificate" error="self-signed certificate in certificate chain">

ToolJet connected over SSL, but doesn't have the certificate authority that signed RDS's certificate.

1. Set `NODE_EXTRA_CA_CERTS` to the RDS bundle: `/home/appuser/certs/global-bundle.pem` in the ToolJet image, or `/home/ubuntu/certs/global-bundle.pem` on the AMI.
2. Restart ToolJet. Node.js reads this variable only when it starts.

Don't turn off certificate checks with `NODE_TLS_REJECT_UNAUTHORIZED=0`: it turns them off for every connection ToolJet makes.

</Symptom>

<Symptom title="The certificate file isn't found" error="Ignoring extra certs from …, load failed">

The path in `NODE_EXTRA_CA_CERTS` doesn't point at a file ToolJet can read, so Node.js skips it, and the connection then fails with a certificate error.

1. Check the path: `/home/appuser/certs/global-bundle.pem` in the ToolJet image.
2. If you mounted your own copy, check that the file is there inside the container, and readable.

</Symptom>

<Symptom title="The connection times out" error="A connection timeout">

ToolJet can't reach the database at all.

1. Check the RDS instance's security group: it must let ToolJet in on port `5432`.
2. Check that `PG_HOST` is the instance's endpoint, and that the instance is **Available**.
3. Test the connection yourself, as below.

</Symptom>

<Symptom title="The password is rejected" error="password authentication failed for user">

1. Check `PG_USER` and `PG_PASS`, and `TOOLJET_DB_USER` and `TOOLJET_DB_PASS`.
2. Check that the user exists on the upgraded instance, and can reach both databases.

</Symptom>

</Symptoms>

## Manual Connection Test {#manual-connection-test}

To test the connection outside ToolJet, use `psql` from a machine that can reach the database, with the RDS bundle downloaded there. `verify-full` checks both the certificate and the host name:

```bash
psql "host=tooljet-db.abc123xyz.us-east-1.rds.amazonaws.com port=5432 dbname=<PG_DB> user=<user> sslmode=verify-full sslrootcert=global-bundle.pem" \
  -c "SELECT version();"
```

It should show `PostgreSQL 16.9`.
