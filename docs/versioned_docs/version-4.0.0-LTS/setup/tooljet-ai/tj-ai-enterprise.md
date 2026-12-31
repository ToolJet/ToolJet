---
id: tj-ai-enterprise
title: ToolJet AI Enterprise
---

import { AiRoute, AiEnvBuilder, Steps } from '@site/src/components/DeployOverview';

<PlanBadge type="enterprise" />
<PlanBadge type="self-hosted" />

ToolJet AI Enterprise is for organizations that need complete control over where AI requests are processed. Instead of sending them to the ToolJet Managed AI Server, you run a ToolJet-provided AI server inside your own environment, with your own LLM API key. Every AI request runs on infrastructure you control, and nothing is sent to ToolJet or processed by it.

It's the setup for strict data residency rules, internal compliance policies, and air-gapped or private-cloud environments that don't allow calls to third-party servers.

- **Full data isolation.** AI requests never reach ToolJet's servers.
- **Cost control and visibility.** Your LLM provider bills you directly, and you see every request in its dashboard. ToolJet doesn't use any AI credits.
- **Flexible key management.** Enter your key in the ToolJet UI, or set it as an environment variable on the server, which suits automated and containerized deployments.

<AiRoute setup="enterprise" />

:::info Not available on ToolJet Cloud
ToolJet AI Enterprise needs you to deploy and run the ToolJet AI server image yourself.
:::

## Set It Up {#setup}

<Steps items={[
  ['Get the server image', 'Contact ToolJet support for the AI server image and the steps to deploy it.'],
  ['Point ToolJet at it', 'Set AI_SERVER_URL on your ToolJet server to your AI server’s address.'],
  ['Add your LLM key', 'Choose your provider and enter its API key, in Settings or as environment variables.'],
]} />

## Deploying the Server Image {#deploying-the-server-image}

Write to [support@tooljet.com](mailto:support@tooljet.com). The support team gives you the AI server image and helps you deploy it.

Once your AI server is running, point ToolJet at it with `AI_SERVER_URL`, set on your ToolJet server. ToolJet then sends every AI request on the instance to that address, including app builds, AI chat and attachments.

If `AI_SERVER_URL` isn't set, ToolJet AI Enterprise sends requests to `http://localhost:3004`. That works only when the AI server listens on that port on the ToolJet server itself. When ToolJet runs in a container, `localhost` is the ToolJet container, so set `AI_SERVER_URL` to the address of the AI server on your network.

:::caution
`AI_SERVER_URL` sends every AI request on the instance to that server, whatever the license or provider. Set it only when you run your own AI server.
:::

## Configuring Your API Key {#configuring-your-api-key}

### Configure via the ToolJet UI {#configure-via-the-tooljet-ui}

To manage the key from the ToolJet interface:

1. Go to **Settings → LLM key**. This is an instance setting for super admins.
    <img className="screenshot-full img-full" style={{ marginTop: '15px' }} src="/img/tooljet-ai/byok/llm-key-v2.png" alt="The LLM key settings" />
2. Select your provider: **Anthropic**, **Grok**, **OpenAI** or **OpenRouter**. If you select **OpenRouter**, also select a model in the **Model** list.
    <img className="screenshot-full img-full" style={{ marginTop: '15px' }} src="/img/tooljet-ai/byok/select.png" alt="Choosing the LLM provider" />
3. Enter the API key from your provider.
4. Click **Save changes**.

ToolJet sends the key securely to your AI server with each AI request.

### Use an Environment Variable {#use-an-environment-variable}

For production deployments and CI/CD pipelines, and wherever secrets shouldn't be typed into a UI, set the key on the ToolJet server. Enter your AI server's address, choose your provider, and copy the variables in the format your deployment uses:

<AiEnvBuilder mode="enterprise" />

After you set the variables and restart ToolJet, go to **Settings → LLM key** and turn on **Apply configuration from environment variables**.

<img className="screenshot-full img-full" src="/img/tooljet-ai/byok/env-var-v3.jpg" alt="The Apply configuration from environment variables toggle" />

When you turn on the toggle, ToolJet checks that `LLM_PROVIDER` is a supported provider and that the matching API key variable is set. If either check fails, the toggle stays off, and an error names the missing or invalid variable. Any other value, such as `gemini`, is rejected.

ToolJet then reads the key from its own environment, and sends it to your AI server with each request. Any key entered earlier in the UI is cleared. With environment variables, you can't choose an OpenRouter model.

## Supported Providers {#supported-providers}

**Anthropic, Grok, OpenAI and OpenRouter are supported.** Support for more LLM providers is planned.

## Frequently Asked Questions {#frequently-asked-questions}

<details id="tj-dropdown">
<summary>**What's the difference between BYOK and ToolJet AI Enterprise?**</summary>

Both use your API key. With BYOK, requests still go through the ToolJet Managed AI Server. With ToolJet AI Enterprise, you run the AI server yourself, so no data leaves your infrastructure at any point.
</details>

<details id="tj-dropdown">
<summary>**Is ToolJet AI Enterprise available on ToolJet Cloud?**</summary>

No. ToolJet AI Enterprise needs you to deploy and run the ToolJet-provided AI server image in your own infrastructure.
</details>

<details id="tj-dropdown">
<summary>**Which way of setting the API key should I use?**</summary>

For production and automated deployments, use environment variables: they keep secrets out of the UI and fit standard secret management. The UI suits simpler setups and development environments.
</details>

<details id="tj-dropdown">
<summary>**What happens if both the UI key and the environment variable are set?**</summary>

When **Apply configuration from environment variables** is on, ToolJet uses the environment variable and ignores the key entered in the UI.
</details>

<details id="tj-dropdown">
<summary>**Can I use ToolJet AI Enterprise in an air-gapped environment?**</summary>

Yes, as long as you can deploy the AI server image inside your network, and your LLM provider's API can be reached from it.
</details>
