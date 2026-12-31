---
id: managed-with-cloud
title: Setup ToolJet Managed AI Server with ToolJet Cloud
sidebar_label: ToolJet AI Server on Cloud
---

import { AiRoute, Steps } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

On **ToolJet Cloud**, ToolJet AI is ready the moment you sign in. AI requests go to the ToolJet Managed AI Server, which calls the LLM provider with ToolJet's own key, and the usage comes out of your workspace's [AI credits](/docs/build-with-ai/ai-credits). There's nothing to install or configure.

<AiRoute setup="cloud" />

To see how this compares with the other setups, read [Setup ToolJet AI](/docs/setup/tooljet-ai/overview).

## Get Started {#setup}

<Anchors ids="prerequisites" />

Every ToolJet Cloud workspace has ToolJet AI turned on, so there are no prerequisites.

<Steps items={[
  ['Sign in', 'Open your ToolJet Cloud workspace.'],
  ['Use ToolJet AI', 'Generate an app from a prompt, fix a component, or use any other AI capability in the app builder.'],
  ['Watch your credits', 'Your monthly and add-on AI credits pay for each request. See how many you’ve used in Settings → Subscription.'],
]} />

For everything ToolJet AI can do, see [AI capabilities](/docs/build-with-ai/use-ai-in-tooljet#ai-capabilities).

## Billing {#billing}

AI credits are pooled at the **workspace level**, so everyone in the workspace draws from the same balance. To learn how requests use credits, and how to buy more, see [Understanding AI Credits](/docs/build-with-ai/ai-credits).

## Switching the AI Provider {#switching-the-ai-provider}

With this setup, each person picks the LLM provider and model for their own AI chats. See [Selecting an AI Model](/docs/build-with-ai/model-selection).

## Switching to a Different Setup {#switching-to-a-different-setup}

On ToolJet Cloud Enterprise, you can use your own LLM API key instead, so your LLM provider bills you directly and no AI credits are used. See [Bring Your Own Key (BYOK)](/docs/setup/tooljet-ai/bring-your-own-key).
