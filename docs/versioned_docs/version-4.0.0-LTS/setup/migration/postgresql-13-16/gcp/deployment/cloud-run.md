---
id: cloud-run
title: Cloud Run
slug: /setup/postgresql-13-16/gcp/deployment/cloud-run/
---

The upgrade keeps your instance's connection details, so ToolJet's settings stay the same. You don't need to redeploy ToolJet with new settings.

### Step 1: Check ToolJet on Cloud Run {#step-1-deploy-to-cloud-run}

If you set ToolJet up with [Google Cloud Run](/docs/setup/google-cloud-run), it reaches Cloud SQL at the instance's private IP address, through your VPC network. Check that `PG_HOST`, and `TOOLJET_DB_HOST` if it's the same database, are still that address:

```bash
gcloud run services describe <service> --region=<region> \
  --format="yaml(spec.template.spec.containers[0].env)"
```

Then check that ToolJet started after the upgrade:

```bash
gcloud logging read \
  'resource.type="cloud_run_revision" AND textPayload:"TOOLJET APPLICATION STARTED SUCCESSFULLY"' \
  --limit 1 --freshness 1h
```

If ToolJet lost its connection during the upgrade and didn't recover, restart it with a new revision: open the service in the Cloud Run console, click **Edit & deploy new revision**, and click **Deploy** without changing anything.

Keep the service at one instance, unless you've added a shared Redis: see [Workflows and More Instances](/docs/setup/google-cloud-run#workflows).

If ToolJet doesn't start, see [Verification and Troubleshooting](/docs/setup/postgresql-13-16/gcp/verification/).
