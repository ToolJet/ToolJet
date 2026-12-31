---
id: upgrade-to-lts
title: Upgrading ToolJet to the LTS Version
slug: /setup/upgrade-to-lts/
---

import { UpgradePath, UpgradeLinks } from '@site/src/components/DeployOverview';

ToolJet's Long Term Support (LTS) versions give you a stable, supported version to build on. ToolJet releases a new LTS version every three to five months, and supports each one for at least 18 months, so you get security fixes and improvements without changing versions all the time.

How you upgrade depends on the version you run now. Some versions change how apps behave, and each of those has a migration guide to read first. Tell us where you're starting, and you'll see every step on the way.

## Find Your Upgrade Path {#upgrade-path}

<UpgradePath />

## Check the Latest LTS Version {#check-the-latest-lts-version}

LTS images are published on [Docker Hub](https://hub.docker.com/r/tooljet/tooljet/tags). Two kinds of tag point at them:

- **`tooljet/tooljet:ee-lts-latest`** always means the newest LTS version, so you get it each time you pull the image.
- **A version tag**, such as `tooljet/tooljet:v4.x.x-lts`, stays on one version, so you decide when to upgrade.

To choose between them, see [Deployment Version](/docs/setup/choose-your-tooljet).

## Before You Upgrade {#prerequisites}

:::warning Back up your PostgreSQL databases
Before you upgrade, back up **both** of ToolJet's databases, so you can go back if something goes wrong:

1. **`PG_DB`**, the application database, with your users, apps and settings.
2. **`TOOLJET_DB`**, the internal database, with your ToolJet Database tables.
:::

- **On a version earlier than v2.23.0-ee2.10.2?** Upgrade to v2.23.0-ee2.10.2 first, then to the LTS.
- **Coming from ToolJet 2?** From ToolJet 3.0, ToolJet Database is required, and with it PostgREST. Read the [ToolJet 3.0 Migration Guide](/docs/setup/upgrade-to-v3/) for this and the other breaking changes.

## Upgrade on Your Platform {#upgrade-process}

Each deployment guide has its own upgrade steps. Choose where you run ToolJet:

<UpgradeLinks />
