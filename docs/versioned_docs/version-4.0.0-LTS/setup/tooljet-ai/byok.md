---
id: bring-your-own-key
title: Bring Your Own Key (BYOK)
sidebar_label: Bring Your Own LLM Key
---

import { AiRoute, AiEnvBuilder } from '@site/src/components/DeployOverview';
import { Anchors } from '@site/src/components/EnvVars';

<PlanBadge type="enterprise" />

**Availability:** BYOK is available on Enterprise plans, on both ToolJet Cloud and self-hosted deployments.

Bring Your Own Key (BYOK) lets ToolJet use an API key from your own LLM provider account, instead of ToolJet's key and your ToolJet AI credits. It's the setup to choose when you want direct control over AI usage and costs:

- **Cost control.** Your LLM provider bills you directly, separately from your ToolJet subscription. ToolJet doesn't use any AI credits for these requests.
- **Visibility.** You see every request in your provider's dashboard, where you can also set rate limits and spending caps.
- **No infrastructure changes.** Requests still go through the ToolJet Managed AI Server. Only the key it uses to call the LLM provider changes.

<AiRoute setup="byok" />

:::info
With BYOK, AI requests still go through the ToolJet Managed AI Server. If nothing may leave your own infrastructure, use [ToolJet AI Enterprise](/docs/setup/tooljet-ai/tj-ai-enterprise) instead.
:::

## Before You Begin {#prerequisites}

<Anchors ids="anthropic grok openai openrouter" />

You need an API key from one of the supported providers:

| Provider | Where to get a key | Variable |
|:--|:--|:--|
| Anthropic | [Anthropic's documentation](https://platform.claude.com/docs/en/api/overview#getting-api-keys) | `ANTHROPIC_API_KEY` |
| Grok | [The xAI console](https://console.x.ai) | `GROK_API_KEY` |
| OpenAI | [The OpenAI platform](https://platform.openai.com/api-keys) | `OPENAI_API_KEY` |
| OpenRouter | [openrouter.ai/keys](https://openrouter.ai/keys) | `OPENROUTER_API_KEY` |

**OpenRouter** also lets you pick the exact model to use. See [Selecting an Exact Model](/docs/build-with-ai/model-selection#selecting-an-exact-model). ToolJet lists only the OpenRouter models that support the `tools`, `response_format` and `structured_outputs` parameters, and have a context window of at least 200,000 tokens. The ToolJet server gets this list from `https://openrouter.ai/api/v1/models`, so a self-hosted deployment needs outbound access to `openrouter.ai`.

## Add Your Key in Settings {#configuring-your-api-key-via-ui}

1. Go to **Settings → LLM key**. On a self-hosted deployment, this is an instance setting for super admins. On ToolJet Cloud, workspace admins can open it.
    <img className="screenshot-full img-full" style={{ marginTop: '15px' }} src="/img/tooljet-ai/byok/llm-key-v2.png" alt="The LLM key settings" />
2. Select your provider: **Anthropic**, **Grok**, **OpenAI** or **OpenRouter**. **ToolJet managed**, the default, uses ToolJet AI credits instead.
    <img className="screenshot-full img-full" style={{ marginTop: '15px' }} src="/img/tooljet-ai/byok/select.png" alt="Choosing the LLM provider" />
    If you select **OpenRouter**, a **Model** list appears with the compatible models. Select the one to use: you can't save without one.
3. Enter the API key from your provider.
4. Click **Save changes**.

ToolJet now uses your key for every request to your LLM provider.

## Add Your Key with Environment Variables {#configuring-your-api-key-via-environment-variables}

On a self-hosted deployment, you can set the key on the ToolJet server instead, which keeps it out of the UI and fits the way you already manage secrets. Choose your provider, and copy the variables in the format your deployment uses:

<AiEnvBuilder mode="byok" />

After you set the variables and restart ToolJet, go to **Settings → LLM key** and turn on **Apply configuration from environment variables**.

<img className="screenshot-full img-full" src="/img/tooljet-ai/byok/env-var-v3.jpg" alt="The Apply configuration from environment variables toggle" />

When you turn on the toggle, ToolJet checks that `LLM_PROVIDER` is `anthropic`, `grok`, `openai`, `openrouter` or `tooljet_managed`, and that the matching API key variable is set. If either check fails, the toggle stays off, and an error names the missing or invalid variable. Any other value, such as `gemini`, is rejected.

:::note
With environment variables, you can't choose the OpenRouter model yet: ToolJet uses **GPT-5**. Choosing the model through a variable is planned for a future release.
:::

## Supported Providers {#supported-providers}

**Anthropic, Grok, OpenAI and OpenRouter are supported.** Google Gemini isn't available for BYOK. Support for more LLM providers is planned.

:::info
OpenRouter offers many models, and not all of them have been tested with ToolJet. If the model you pick behaves unexpectedly, try a different one.
:::

## Frequently Asked Questions {#frequently-asked-questions}

<details id="tj-dropdown">
<summary>**Will I still be charged ToolJet AI credits after configuring BYOK?**</summary>

No. Once a valid API key is set, every AI request uses your key and is billed to your LLM provider account. ToolJet AI credits aren't used.
</details>

<details id="tj-dropdown">
<summary>**Does ToolJet store my API key?**</summary>

ToolJet stores your API key securely in your settings, and uses it only to authenticate your AI requests.
</details>

<details id="tj-dropdown">
<summary>**Does BYOK work on ToolJet Cloud?**</summary>

Yes. BYOK works on both ToolJet Cloud and self-hosted deployments.
</details>

<details id="tj-dropdown">
<summary>**Can I switch back to ToolJet AI credits?**</summary>

Yes. Select **ToolJet managed** as the provider in **Settings → LLM key** at any time.
</details>

<details id="tj-dropdown">
<summary>**What happens if my API key is invalid or expires?**</summary>

AI features stop working until you enter a valid key in **Settings → LLM key**.
</details>

<details id="tj-dropdown">
<summary>**Can people choose their own AI provider or model with BYOK?**</summary>

No. With BYOK, an admin sets the LLM provider, and the model on OpenRouter, for everyone, and people can't change it for themselves. To let each person choose, the admin selects **ToolJet managed**. See [Selecting an AI Model](/docs/build-with-ai/model-selection).
</details>
