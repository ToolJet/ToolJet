---
id: docker
title: Docker
slug: /setup/postgresql-13-16/aws/deployment/docker/
---

import { PgConnect } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

After the upgrade, RDS expects SSL. ToolJet needs two more variables in its `.env` file, and a restart:

<PgConnect cloud="aws" platform="docker" />

### 1. Check docker-compose.yaml {#1-update-docker-composeyaml}

You don't need to change `docker-compose.yaml`. The ToolJet image already includes the RDS certificate bundle, at `/home/appuser/certs/global-bundle.pem`, so there's nothing to mount.

### 2. Update the .env File {#2-update-env-file}

Add the two variables to `.env`, next to your database settings. If the upgrade gave your database a new endpoint, also update `PG_HOST`, and `TOOLJET_DB_HOST` if it's the same database:

```bash
PG_HOST=tooljet-db.abc123xyz.us-east-1.rds.amazonaws.com
PG_PORT=5432

PGSSLMODE=require
NODE_EXTRA_CA_CERTS=/home/appuser/certs/global-bundle.pem
```

### 3. Apply the Changes {#3-apply-changes}

From the folder with `docker-compose.yaml`, re-create the containers, then check the log for the line that says ToolJet started:

```bash
docker compose up -d
docker compose logs tooljet | grep "TOOLJET APPLICATION STARTED SUCCESSFULLY"
```

If ToolJet doesn't start, see [Verification and Troubleshooting](/docs/setup/postgresql-13-16/aws/verification/). For the full Docker setup, see [Docker](/docs/setup/docker).
