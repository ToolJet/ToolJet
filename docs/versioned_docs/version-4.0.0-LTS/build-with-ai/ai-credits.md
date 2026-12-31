---
id: ai-credits
title: Understanding AI Credits
---

import { Anchors } from '@site/src/components/EnvVars';

With ToolJet Managed AI, every AI action in ToolJet uses credits: building an app, changing a component, writing a query. A credit is a standard unit of AI work, so you can compare the cost of very different requests. This page explains how credits are used, the two kinds of credits, and how to check and top up what you have.

:::info
Credits apply to ToolJet Managed AI. With [Bring Your Own Key](/docs/setup/tooljet-ai/bring-your-own-key), [ToolJet AI Enterprise](/docs/setup/tooljet-ai/tj-ai-enterprise) or [ToolJet MCP](/docs/build-with-ai/mcp/overview), your model provider bills you instead, and no credits are used.
:::

## How Credits Are Used {#how-credits-are-consumed}

The credits a request uses depend on how much work it takes and how much of the chat the AI has to read to stay on track. A small layout change costs far less than building a multi-page app with its data. The model matters too: each model in the [model picker](./model-selection.md) shows its typical credits for an app of one to five pages.

To get more done per credit:

- **Start a new chat for an unrelated task.** A long chat makes every request read more context.
- **Be specific.** Name the component, query or data source you want changed, or [@mention it](./referencing-app-resources.md).
- **Pick a model that fits the job.** A lower-cost model is often enough for a small edit.

<Anchors ids="credit-usage" />

## Monthly and Add-on Credits {#types-of-credits}

You use monthly credits first, and add-on credits only after the monthly credits run out.

### Monthly Credits

Monthly credits come with your plan. They renew every month on your billing date, even on an annual plan, and unused credits don't carry over to the next month.

### Add-on Credits

<PlanBadge type="pro" />

Add-on credits are a one-time purchase on top of your monthly credits. They come in multiples of 100 and are valid for one year from the purchase date. When you buy more, the validity of all your add-on credits is extended from the latest purchase. See the [pricing](https://www.tooljet.com/pricing) page for details.

## Credit Allocation

Your plan includes credits for each builder every month. The credits of all builders, and any add-on credits, go into one shared pool:

- For the whole instance on [self-hosted](/docs/tj-setup/tj-deployment#self-hosted-tooljet) deployments.
- For each workspace on [ToolJet Cloud](/docs/tj-setup/tj-deployment#tooljet-cloud).

Admins can see how much of the pool each builder uses, and set a limit for each builder, on the [AI credits usage](./ai-credits-usage.md) page.

## Checking Your Credits {#check-available-credits}

### In the AI Chat {#inside-app-builder}

- **Credits left:** open the model picker at the bottom-left of the message box. Its last line shows how many credits are left, split into monthly and add-on credits. When an admin has set per-builder limits, you see your own remaining credits instead of the whole pool.
- **Credits used by this chat:** click **Session overview**, the gauge next to the send button. It shows the tokens and credits of your latest request and of the chat so far.
- **Credits used by a build:** the summary line under each finished build shows the credits it used.

<!-- TODO screenshot: /img/build-with-ai/credits/picker-credits-left.png | img-m | alt: The bottom of the model picker showing the credits left, split into monthly and add-on credits | shows: the model picker footer with a working credit balance and the Session overview gauge; needs AI credits on the platform test instance (it shows Credit balance unavailable today) -->

### In Settings {#inside-settings}

- **AI credits usage** shows what's left in the monthly and add-on pools, and how much each builder has used this billing cycle. Super Admins open it on self-hosted instances, and workspace Admins on ToolJet Cloud. See [AI Credits Usage](./ai-credits-usage.md).
- On ToolJet Cloud, **Settings > Subscription** also shows your monthly and add-on credits, with their renewal and validity dates.

<img className="screenshot-full img-full" src="/img/tooljet-ai/credits/settings.png" alt="The Subscription page on ToolJet Cloud, with monthly recurring and add-on AI credits and the Get AI credits button" />

## Buying Add-on Credits {#buy-add-on-credits}

### Self-Hosted {#self-hosted-deployment}

1. Go to **Settings > License**.
2. Click **Get AI credits** at the top-right.
   <img className="screenshot-full img-full" src="/img/build-with-ai/credits/license-get-ai-credits.png" alt="The top of the License overview page, with Compare plans and Get AI credits" />
3. ToolJet's credits portal opens in a new tab. Choose how many credits you want and complete the payment there.

When the payment goes through, the credits are added to your instance.

### ToolJet Cloud {#cloud-deployment}

1. Go to **Settings > Subscription**.
2. Click **Get AI credits**.
3. In the dialog, enter the number of credits and any promo code, then click **Get AI credits**.
   <img className="screenshot-full img-full" src="/img/tooljet-ai/credits/cloud-modal.png" alt="The Get AI credits dialog on ToolJet Cloud, with the number of credits and a promo code field" />
4. Complete the payment on the payment page.

When the payment goes through, the credits are added to your workspace.
