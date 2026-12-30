---
id: ami
title: AMI
slug: /setup/postgresql-13-16/aws/deployment/ami/
---

import { PgConnect } from '@site/src/components/DeployOverview';

After the upgrade, RDS expects SSL. On the ToolJet AMI, add two variables to `~/app/.env`, and run `setup_app` again:

<PgConnect cloud="aws" platform="ami" />

### 1. Check the Certificate Bundle {#1-download-certificate-on-ami-instance}

`setup_app` downloads the RDS certificate bundle to `/home/ubuntu/certs/global-bundle.pem` each time it runs, so you don't need to download it yourself. To check it's there, connect to the instance and look at the file:

```bash
ssh -i <path-to-key.pem> ubuntu@<instance-ip>
head -1 /home/ubuntu/certs/global-bundle.pem   # -----BEGIN CERTIFICATE-----
```

### 2. Update the Environment File {#2-update-environment-configuration}

Open `~/app/.env`:

```bash
nano ~/app/.env
```

Add the two variables. If the upgrade gave your database a new endpoint, also update `PG_HOST`:

```bash
PG_HOST=tooljet-db.abc123xyz.us-west-1.rds.amazonaws.com
PGSSLMODE=require
NODE_EXTRA_CA_CERTS=/home/ubuntu/certs/global-bundle.pem
```

Put each value on its own line, with no comment after it: systemd reads this file, and doesn't allow comments at the end of a line.

### 3. Restart ToolJet {#3-restart-tooljet-application}

Run `setup_app` again. It keeps the keys it generated the first time, and restarts ToolJet with the new settings:

```bash
cd ~/app && ./setup_app
```

At the end it follows ToolJet's log. When you see `TOOLJET APPLICATION STARTED SUCCESSFULLY`, ToolJet is running. Later, you can check with `sudo journalctl -u nest`.

For the full AMI setup, see [AWS AMI](/docs/setup/ami).
