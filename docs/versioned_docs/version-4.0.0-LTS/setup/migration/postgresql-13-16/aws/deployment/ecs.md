---
id: ecs
title: ECS
slug: /setup/postgresql-13-16/aws/deployment/ecs/
---

import { PgConnect } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

After the upgrade, RDS expects SSL. On ECS, you add two variables to ToolJet's task definition, and deploy the new revision:

<PgConnect cloud="aws" platform="ecs" />

### Step 1: Nothing to Upload {#step-1-upload-certificate-to-ecs-container-instances}

<Anchors ids="using-aws-cli-ssm using-aws-console-ssm-run-command step-3-alternative---using-efs-for-certificate-storage using-aws-cli-1 using-aws-console-1" />

The ToolJet image already includes the RDS certificate bundle, at `/home/appuser/certs/global-bundle.pem`, and refreshes it each time a task starts. You don't need to copy it to your container instances, mount a volume, or store it on EFS. This works the same on Fargate and on EC2.

### Step 2: Update the Task Definition {#step-2-update-ecs-task-definition}

<Anchors ids="using-aws-cli using-aws-console" />

1. Go to **ECS Console** → **Task definitions**, select ToolJet's task definition, and click **Create new revision**.
2. Under **Container definitions**, open the ToolJet container.
3. Under **Environment variables**, add:
   - `PGSSLMODE`: `require`
   - `NODE_EXTRA_CA_CERTS`: `/home/appuser/certs/global-bundle.pem`

   If the upgrade gave your database a new endpoint, also update `PG_HOST`, and `TOOLJET_DB_HOST` if it's the same database.
4. Click **Create**.

<!-- TODO screenshot: the ToolJet container's environment variables in a new task definition revision, with PGSSLMODE and NODE_EXTRA_CA_CERTS -->

If you run workers from a second task definition, add the same variables there.

### Step 3: Update the Service {#step-4-update-ecs-service}

<Anchors ids="using-aws-cli-2 using-aws-console-2" />

1. Go to **ECS Console** → **Clusters**, select your cluster, and open the **Services** tab.
2. Select ToolJet's service, and click **Update**.
3. Choose the revision you just created, and select **Force new deployment**.
4. Click **Update**, and wait for the deployment to finish.

Or, with the AWS CLI:

```bash
aws ecs update-service \
  --cluster <your-cluster> \
  --service <your-service> \
  --task-definition <task-family> \
  --force-new-deployment
```

### Step 4: Verify {#step-5-verify-configuration}

Check that the service's **Running count** matches its **Desired count**:

```bash
aws ecs describe-services --cluster <your-cluster> --services <your-service> \
  --query 'services[0].[runningCount,desiredCount]'
```

Then look for the line that says ToolJet started in the task's logs, in CloudWatch. If it doesn't start, see [Verification and Troubleshooting](/docs/setup/postgresql-13-16/aws/verification/). For the full ECS setup, see [AWS ECS](/docs/setup/ecs).
