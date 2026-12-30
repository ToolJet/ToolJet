---
id: eks
title: Kubernetes EKS
slug: /setup/postgresql-13-16/aws/deployment/eks/
---

import { PgConnect } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

After the upgrade, RDS expects SSL. On EKS, you add two values to ToolJet's Secret, or to your Helm values, and restart the pods. Choose how you deployed:

<PgConnect cloud="aws" platform="kubernetes-eks" />

### 1. No ConfigMap Needed {#1-create-configmap-for-ssl-certificate}

<Anchors ids="3-alternative-using-kubernetes-secret" />

The ToolJet image already includes the RDS certificate bundle, at `/home/appuser/certs/global-bundle.pem`, and refreshes it each time a pod starts. You don't need a ConfigMap, a Secret or a volume for it.

### 2. Update ToolJet's Settings {#2-update-tooljet-deployment}

If you deployed with the manifests from [Kubernetes (EKS)](/docs/setup/kubernetes-eks), ToolJet reads its settings from the `tooljet-server` Secret. Add the two values under `stringData` in `tooljet-secret.yaml`:

```yaml
stringData:
  PGSSLMODE: "require"
  NODE_EXTRA_CA_CERTS: "/home/appuser/certs/global-bundle.pem"
```

If the upgrade gave your database a new endpoint, also update `PG_HOST`, and `TOOLJET_DB_HOST` if it's the same database.

### 3. Apply the Configuration {#4-apply-configuration}

```bash
kubectl apply -f tooljet-secret.yaml
kubectl rollout restart deployment/tooljet
kubectl rollout status deployment/tooljet
```

Pods read the Secret when they start, so the restart is what applies the change. If you run workers, restart `tooljet-worker` too.

### 4. With Helm {#5-using-helm-if-applicable}

The chart puts everything under `env` into ToolJet's Secret, so add the two values there, in `values.yaml`:

```yaml
env:
  PGSSLMODE: "require"
  NODE_EXTRA_CA_CERTS: "/home/appuser/certs/global-bundle.pem"
```

Then upgrade the release, and restart the pods. The chart doesn't restart them when only its Secret changes:

```bash
helm upgrade tooljet tooljet/tooljet -f values.yaml
kubectl rollout restart deployment/tooljet deployment/tooljet-worker-deployment
```

If ToolJet doesn't start, see [Verification and Troubleshooting](/docs/setup/postgresql-13-16/aws/verification/).
