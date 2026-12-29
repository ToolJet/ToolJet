---
id: ami
title: Deploying ToolJet on Amazon AMI
slug: /setup/ami/
sidebar_label: AMI
---

import { PlatformMap, PortRules, SetupBuilder, Steps } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

The ToolJet AMI is a machine image with ToolJet already installed on Ubuntu. You launch an EC2 instance from it, point it at your PostgreSQL database, and run one script. There are no containers to look after: ToolJet, PostgREST and Redis run as services on the instance, behind OpenResty, which also gets HTTPS certificates for your domain.

<PlatformMap platform="ami" />

## Before You Begin {#before-you-begin}

- **A PostgreSQL 16 database** that the instance can reach, such as Amazon RDS for PostgreSQL. Its user needs permission to create databases, because ToolJet creates its databases the first time it starts. For its size, see [System Requirements](/docs/setup/system-requirements).
- **A domain name**, if you want people to open ToolJet at an address such as `https://tooljet.example.com`. You can also use the instance's IP address.
- **Outbound access to ToolJet's AI domains**, to use ToolJet AI. See [Whitelisting Network Access](/docs/setup/tooljet-ai/managed-with-self-hosted#whitelisting-network-access).

## Deploy Automatically {#deploy-using-cloudformation}

<Anchors ids="deploy-using-terraform" />

To create the instance and everything around it in one go, use one of ToolJet's templates:

- **CloudFormation**: download the template, then create a stack from it in the AWS console.
  <!-- TODO verify: this S3 object returned 403 (Requester Pays) on 2026-12-29 -->
  ```bash
  curl -LO https://tooljet-deployments.s3.us-west-1.amazonaws.com/cloudformation/EC2-cloudformation.yml
  ```
- **Terraform**: use the [AWS EC2 using AMI](https://github.com/ToolJet/ToolJet/tree/develop/terraform/AMI_EC2) scripts.

## Deploy Manually {#deploying-tooljet}

### 1. Find the AMI {#find-the-ami}

In the EC2 console, open **Images** > **AMIs**, choose **Public images**, and search for the version you want from [Deployment Version](/docs/setup/choose-your-tooljet). AMIs are named `tooljet_<version>.ubuntu_jammy`, for example `tooljet_v4.x.x-lts.ubuntu_jammy`.

ToolJet publishes its AMIs in **us-west-1 (N. California)**. To launch in another region, copy the AMI there first. In the console, select the AMI and choose **Actions** > **Copy AMI**, or use the AWS CLI:

```bash
aws ec2 copy-image \
  --source-region us-west-1 \
  --source-image-id <ami-id> \
  --region <your-region> \
  --name "ToolJet-<version>"
```

Copying takes a few minutes.

### 2. Launch an Instance {#launch-an-instance}

Launch an EC2 instance from the AMI, with at least 4 GB of memory, such as a `t3.medium`. Give it a new security group with these inbound rules:

<PortRules />

If you'll use a domain, give the instance an Elastic IP address, so its address doesn't change when the instance restarts.

### 3. Set Up ToolJet {#set-up-tooljet}

Connect to the instance and open ToolJet's settings:

```bash
ssh -i <path-to-key.pem> ubuntu@<public-ip-of-the-instance>
cd ~/app
nano .env
```

Enter your address and database, and set these values in `.env`:

<SetupBuilder platform="ami" />

### 4. Start ToolJet {#start-tooljet}

```bash
./setup_app
```

The script generates ToolJet's keys, checks that it can reach your database, starts Redis, OpenResty and PostgREST, sets up the databases, and starts ToolJet. Then it shows ToolJet's log. When the log says `TOOLJET APPLICATION STARTED SUCCESSFULLY`, press **Ctrl+C** to stop watching. ToolJet keeps running.

If you use a domain, add a DNS `A` record that points it at the instance's IP address. ToolJet is then served at the address in `TOOLJET_HOST`. When it starts with `https://`, OpenResty gets a certificate from [Let's Encrypt](https://letsencrypt.org/) for you.

Each time you change `.env`, run `./setup_app` again. It keeps the keys it generated the first time.

## Workflows {#workflows}

<Anchors ids="enabling-workflow-scheduling" />

Workflow schedules, and ToolJet's other background jobs, run only when `WORKER=true` is set. The AMI's `.env` doesn't set it, so add it, as above, and run `./setup_app` again. To run more workflow jobs at the same time, raise `TOOLJET_WORKFLOW_CONCURRENCY`:

```bash
WORKER=true
TOOLJET_WORKFLOW_CONCURRENCY=5
```

The instance uses the Redis installed on it, so there's nothing else to set up. Moving from Temporal-based workflows? See the [Workflow Migration Guide](/docs/setup/workflow-temporal-to-bullmq-migration/).

## Upgrading to the Latest LTS Version {#upgrading-to-the-latest-lts-version}

<Anchors ids="prerequisites-for-upgrading upgrade-steps 1-copy-the-env-file-from-the-old-instance 2-stop-the-old-ec2-instance 3-launch-a-new-ec2-instance-using-the-latest-ami 4-transfer-the-env-file-to-the-new-instance 5-start-the-application" />

You don't upgrade an AMI instance in place. You launch a new instance from the newer AMI, and give it the old instance's `.env`.

<Steps items={[
  ['Save .env', 'Back up your database, and copy .env from the old instance.'],
  ['Launch a new instance', 'Stop the old instance, and launch one from the newer AMI.'],
  ['Run setup_app', 'Put .env on the new instance, and run ./setup_app.'],
]} />

1. **Back up your database**, for example with an RDS snapshot, so you can go back if you need to.
2. **Copy `.env` from the old instance**. It holds `LOCKBOX_MASTER_KEY`, which ToolJet needs to read your data source credentials, so keep it safe:
   ```bash
   scp -i <path-to-key.pem> ubuntu@<old-instance-ip>:~/app/.env ./tooljet.env
   ```
3. **Stop the old instance**, and keep it stopped while you set up the new one. Don't terminate it until the new instance works.
4. **Launch a new instance** from the newer AMI, as in [Find the AMI](#find-the-ami) and [Launch an Instance](#launch-an-instance), with the same security group.
5. **Put `.env` on the new instance** and start ToolJet:
   ```bash
   scp -i <path-to-key.pem> ./tooljet.env ubuntu@<new-instance-ip>:~/app/.env
   ssh -i <path-to-key.pem> ubuntu@<new-instance-ip>
   cd ~/app && ./setup_app
   ```
6. **Move your address**: point your Elastic IP address or DNS record at the new instance.

:::warning
- **Coming from ToolJet 3?** Read the [v4 Migration Guide](/docs/setup/upgrade-to-v4/) first, for the breaking changes.
- **On a version earlier than v2.23.0-ee2.10.2?** Upgrade to v2.23.0-ee2.10.2 first.
:::
