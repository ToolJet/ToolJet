---
id: gke
title: Google Kubernetes Engine
slug: /setup/postgresql-13-16/gcp/deployment/gke/
---

The upgrade keeps your instance's connection details, so ToolJet's settings stay the same. Restart the ToolJet pods after the upgrade, so they reconnect, and check that they started.

### Step 1: Check the Database Settings {#step-1-create-configmap-for-database-configuration}

If you set ToolJet up with [Kubernetes (GKE)](/docs/setup/kubernetes-gke), it reads its database settings from the `tooljet-server` Secret. Check that `PG_HOST`, and `TOOLJET_DB_HOST` if it's the same database, are still your Cloud SQL instance's IP address:

```bash
kubectl get secret tooljet-server -o jsonpath='{.data.PG_HOST}' | base64 -d; echo
```

You don't need a new ConfigMap, or any other change, for the upgrade.

### Step 2: Restart ToolJet {#step-2-update-tooljet-deployment}

```bash
kubectl rollout restart deployment/tooljet
kubectl rollout status deployment/tooljet
kubectl logs deployment/tooljet | grep "TOOLJET APPLICATION STARTED SUCCESSFULLY"
```

If you run workers, restart `tooljet-worker` too. With Helm, restart `tooljet` and `tooljet-worker-deployment`.

If ToolJet doesn't start, see [Verification and Troubleshooting](/docs/setup/postgresql-13-16/gcp/verification/).
