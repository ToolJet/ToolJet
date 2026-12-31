---
id: model-selection
title: Selecting an AI Model
---

import { Anchors } from '@site/src/components/EnvVars';

Different models suit different work. A quick, low-cost model is fine for a small change, and a stronger one pays off when you build a large app or care most about the design. ToolJet AI lets you choose the model for each chat, or leave the choice to **Auto**.

:::info
Choosing a model in the AI chat is available with **ToolJet Managed AI**, on ToolJet Cloud and self-hosted instances. If your admin has set up [Bring Your Own Key](/docs/setup/tooljet-ai/bring-your-own-key) or [ToolJet AI Enterprise](/docs/setup/tooljet-ai/tj-ai-enterprise) with a provider other than **ToolJet managed**, the admin's provider is used and the model picker isn't shown.
:::

<Anchors ids="switching-the-ai-provider where-to-find-it" />

## Choosing a Model in the AI Chat

The model picker sits at the bottom-left of the message box, in the AI chat and in the prompt box on the Home page. It opens by itself the first time you type a prompt, so you can see which model you're on.

<img className="screenshot-full img-m" src="/img/build-with-ai/ai-chat/model-picker.png" alt="The model picker open on its Recommended tab, listing Auto and three models, each with its typical build time and credits" />

1. Click the model picker. It shows the current model, or **Auto**.
2. Pick a tab: **Recommended**, or one of the providers, **OpenAI**, **Claude**, **DeepSeek**, **Grok** and **Gemini**.
3. Select a model. Each row shows a short label, such as **Best value** or **Balanced**, and the typical build time and credits for an app of one to five pages. Larger apps take longer and use more credits.

**Auto** is pinned at the top of every tab, and it's what you get until you choose a model yourself. It picks a model for each request: a capable one for a new app or a large change, and a quicker one for a small edit.

<Anchors ids="how-it-works when-you-can-switch" />

### How the Choice Applies

- **Your choice is personal.** Other people in your workspace can pick their own models without affecting yours.
- **It applies to the chat you picked it in.** Your other chats keep their own models, and a new chat starts with your most recent pick. Choosing a model on the Home page sets the starting point for the next app you build.
- **You can switch at any time** while the AI isn't working. The picker is turned off while a response is being generated. A build running in another chat doesn't block switching in this one.
- **On the free plan**, only Auto and a few lower-cost models can be picked. The others are marked as available on a paid plan.

The bottom of the picker shows how many credits are left, split into monthly and add-on credits. See [Understanding AI Credits](./ai-credits.md).

## Using an Exact Model Through OpenRouter {#selecting-an-exact-model}

<PlanBadge type="enterprise" />

To use a model that isn't in the picker, an admin can set up **OpenRouter** as the LLM provider with [Bring Your Own Key](/docs/setup/tooljet-ai/bring-your-own-key). The model then applies to everyone, in the whole workspace on ToolJet Cloud or the whole instance when self-hosted. Only models that work with ToolJet AI are listed: the model must support the `tools`, `response_format` and `structured_outputs` parameters and have a context window of at least 200,000 tokens.

<Anchors ids="steps" />

1. Go to **Settings > LLM key**.
2. From the provider dropdown, select **OpenRouter**.
    <img className="screenshot-full img-m" src="/img/tooljet-ai/model/open-router.png" alt="The LLM key settings with OpenRouter selected as the provider" />
3. In the **Model** dropdown, select the model. Each one is listed with its context window.
    <img className="screenshot-full img-s" src="/img/tooljet-ai/model/models.png" alt="The Model dropdown listing compatible OpenRouter models with their context windows" />
4. Enter your OpenRouter API key.
5. Click **Save changes**.

See [Bring Your Own Key](/docs/setup/tooljet-ai/bring-your-own-key) for the full setup.

## Things to Keep in Mind

- The same request can use a different number of credits on different models. See [Understanding AI Credits](./ai-credits.md) for how credits are counted, and [AI Model Performance](./ai-model-guide.md) for how the models compared on the same app.
- Models other than the recommended ones haven't all been tuned to the same level, so results can differ.
- OpenRouter offers many models. ToolJet lists only those that meet the requirements above, but not all of them have been tested with ToolJet. If a model behaves unexpectedly, try another.
