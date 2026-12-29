---
id: try-tooljet
title: Try ToolJet
slug: /setup/try-tooljet/
description: Run ToolJet on your own computer with a single Docker command.
---

import { TryScene, TryCommand, TryParts, Links } from '@site/src/components/DeployOverview';

The quickest way to see ToolJet in action is to run it on your own computer. A single Docker command starts ToolJet with its own PostgreSQL database and everything else it needs inside the same container, so there's nothing else to install or connect. All you need is [Docker](https://docs.docker.com/get-started/get-docker/).

<TryScene />

## Run ToolJet {#on-local-with-docker}

Copy the command below and run it in a terminal. It starts ToolJet on port 80. If something else on your computer already uses port 80, choose another port, and the command changes to match.

<TryCommand />

The first time, Docker downloads the image, so it can take a few minutes before ToolJet starts.

## What's Inside the Container {#setup-information}

The container runs everything ToolJet needs, side by side. The command keeps your data in a Docker volume named `tooljet_data`, set by its `-v` flag, so your applications and users are still there after you stop and start ToolJet, or re-create the container with the same command.

<TryParts />

## Stop and Start ToolJet

To stop ToolJet, and to start it again later, use the container's name:

```bash
docker stop tooljet
docker start tooljet
```

To try ToolJet with different settings, add any of the [environment variables](/docs/setup/env-vars) to the command, with `--env` for each variable or `--env-file` for a file of them.

## Use ToolJet AI

ToolJet AI is turned on in this container. It needs to reach ToolJet's AI services, so if your network restricts outbound traffic, allow the domains listed in [Whitelisting Network Access](/docs/setup/tooljet-ai/managed-with-self-hosted#whitelisting-network-access).

## Next Steps

When you're ready to set ToolJet up for your team, deploy it on the platform you already use.

<Links items={[
  ['/docs/setup/#deploy', 'Deploy ToolJet', 'Every platform ToolJet runs on.'],
  ['/docs/setup/docker', 'Docker Compose', 'Run ToolJet on a single server.'],
  ['/docs/setup/system-requirements', 'System requirements', 'The machines each part of a deployment needs.'],
]} />
