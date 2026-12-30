---
id: digitalocean
title: DigitalOcean
slug: /setup/digitalocean/
---

import { PlatformMap, PortRules, Steps } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

A DigitalOcean Droplet makes a simple home for ToolJet. You create an Ubuntu Droplet, open the ports ToolJet needs, install Docker, and then run ToolJet with the [Docker Compose](/docs/setup/docker) setup, with PostgreSQL on the same Droplet.

<PlatformMap platform="digitalocean" />

To use ToolJet AI, the Droplet needs outbound access to ToolJet's AI domains. See [Whitelisting Network Access](/docs/setup/tooljet-ai/managed-with-self-hosted#whitelisting-network-access).

## Create the Droplet {#create-the-droplet}

1. In DigitalOcean, open the **Create** menu and select **Droplet** under **Core Cloud**.
   <img className="screenshot-full img-m" src="/img/setup/digitalocean/create-droplet-menu.png" alt="The DigitalOcean Create menu with Droplet under Core Cloud" />
2. Choose these options:
   - **Image**: Ubuntu.
   - **Size**: 2 vCPUs and 4 GB of memory or more. For example, select **Bundled**, then **Basic**, and choose a suitable plan. See [System Requirements](/docs/setup/system-requirements).
     <img className="screenshot-full img-m" src="/img/setup/digitalocean/bundled-basic-plan.png" alt="A Bundled Basic Droplet plan with 2 vCPUs and 4 GB of memory selected" />
   - **Authentication**: an SSH key, or a password.
3. Click **Create Droplet**, and note the public IP address it gets.

## Open the Ports {#open-the-ports}

Create a Cloud Firewall for the Droplet, with these inbound rules. Keep SSH open only to your own IP address, and HTTP and HTTPS open to everyone, so people can reach ToolJet.

<PortRules />

## Install Docker {#install-docker}

Connect to the Droplet over SSH, then install Docker and Docker Compose:

```bash
apt update && apt upgrade -y
apt install -y docker.io curl
systemctl enable --now docker
curl -SL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 -o /usr/local/bin/docker-compose
chmod +x /usr/local/bin/docker-compose
```

Check that both work:

```bash
docker --version
docker-compose --version
```

These commands install Compose as the `docker-compose` command, so type `docker-compose` wherever the Docker Compose guide says `docker compose`.

## Deploy ToolJet {#deploy-tooljet}

Follow [Docker Compose](/docs/setup/docker#deployment-options), from creating the files onwards. For the address, use your domain if you have one pointing at the Droplet, or the Droplet's IP address, such as `http://203.0.113.10`.

## Upgrading to the Latest LTS Version {#upgrading-to-the-latest-lts-version}

<Anchors ids="prerequisites-for-upgrading" />

ToolJet on a Droplet upgrades the same way as any Docker Compose setup:

<Steps items={[
  ['Back up', 'Save both databases, so you can go back if you need to.'],
  ['Choose the version', 'Set the ToolJet image in docker-compose.yaml to the version you want.'],
  ['Restart', 'Download the new image and re-create the containers.'],
]} />

For the commands, see [Upgrading](/docs/setup/docker#upgrading-to-the-latest-lts-version) in the Docker Compose guide.
