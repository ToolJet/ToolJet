---
id: docker
title: Docker
slug: /setup/postgresql-13-16/gcp/deployment/docker/
---

The upgrade keeps your instance's connection details, so ToolJet's settings stay the same. Restart ToolJet after the upgrade, so it reconnects, and check that it started.

### 1. Connect to Your Compute Engine Instance {#1-ssh-into-your-gce-instance}

```bash
gcloud compute ssh <instance-name> --zone=<zone>
```

### 2. Check docker-compose.yaml and .env {#2-update-docker-composeyaml}

Go to the folder with `docker-compose.yaml`, and check that `PG_HOST` in `.env`, and `TOOLJET_DB_HOST` if it's the same database, is still your Cloud SQL instance's IP address:

```bash
grep -E "^(PG_HOST|PG_PORT|TOOLJET_DB_HOST)=" .env
```

You don't need to add anything for the upgrade.

### 3. Apply the Changes {#3-apply-changes}

Restart ToolJet, and look for the line that says it started:

```bash
docker compose up -d --force-recreate tooljet
docker compose logs tooljet | grep "TOOLJET APPLICATION STARTED SUCCESSFULLY"
```

If ToolJet doesn't start, see [Verification and Troubleshooting](/docs/setup/postgresql-13-16/gcp/verification/). For the full Docker setup, see [Docker](/docs/setup/docker).
