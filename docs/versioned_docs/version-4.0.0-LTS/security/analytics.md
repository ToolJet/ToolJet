---
id: analytics
title: Usage Analytics
toc_max_heading_level: 2
---

<PlanBadge type="enterprise" />

Usage Analytics shows how the released applications in a workspace are used. It shows how many people open each application, whether they come back, and how many users with access use it. Admins can use it to find the applications that teams use most and the applications that nobody uses.

Role Required: **Admin**

## How Usage Is Counted

Usage Analytics counts **app opens**. An app open is recorded when a signed-in user opens an application through its released link. A user who opens an application in a period is an **active user** for that period.

| Counted | Not counted |
|:--------|:------------|
| A workspace member opens a released application | An application is opened in the app builder or in preview |
| A signed-in workspace member opens a public application that they have access to | A visitor who isn't signed in opens a public application |

All dates are in UTC. Figures can take up to five minutes to update after an application is opened.

Daily usage is kept for 13 months. The activity chart marks the first day that usage was recorded. No usage is available before that day.

:::info
On self-hosted instances, you can turn off Usage Analytics with the `ANALYTICS_ENABLED` environment variable. When it's turned off, no app opens are recorded. See [Environment Variables](../setup/configuration/env-vars.md#usage-analytics).
:::

### Public Application Behavior

A public application can be opened by anyone with its link, without signing in. Only visits from workspace members who are signed in and have access to the application are counted. Other visits aren't counted, such as visits from people who aren't signed in, users from another workspace, or members without access to the application.

Public applications show a **Public** tag in Usage Analytics. Their active users can be lower than their actual usage.

## View Usage Analytics

1. Click the settings icon (⚙️) at the bottom of the left sidebar.
2. Select **Analytics**. The workspace overview opens.
3. Select a date range at the top right: **Last 7 days**, **Last 30 days** (default) or **Last 90 days**.

To select exact dates:

1. Click **Custom**.
2. Select a start date and an end date.
3. Click **Apply**.

A custom range can be up to 400 days long.

To open the details of a single application, click its name in the **Apps** table.

:::info
You can also open the details of an application from the ToolJet dashboard. Hover over the application's card and click the `⋮` icon. Then select **View analytics**. This option appears only for released applications.
:::

## Workspace Overview

The workspace overview shows how all released applications in the workspace are used.

Every number covers the dates you select at the top right. Some numbers are compared with the same number of days just before those dates. For example, if you select **Last 30 days**, the numbers are compared with the 30 days before that.

<img className="screenshot-full img-full" src="/img/security/analytics/workspace-overview.png" alt="Usage Analytics workspace overview with active users, retention rate, active apps, user lifecycle and the Apps table" />

| Section | What It Shows |
|:--------|:--------------|
| **Active users** | How many people opened at least one application. The badge shows how much this number went up or down compared with the same number of days before. |
| **Retention rate** | How many people who used applications in the same number of days before also used them in the selected dates. For example, if 52 people used applications in the 30 days before and 45 of them came back, the retention rate is 86.5%. |
| **Active apps** | How many released applications were opened at least once, out of all released applications. |
| **Active users over time** | A chart of active users for each day, week or month. The dashed line, labeled **Previous period**, shows the same number of days before. A person who opens applications many times in one day, week or month is counted once. |
| **User lifecycle** | Everyone who ever opened an application in this workspace, sorted into the groups below. |
| **Apps** | The released applications, with the most used first. Each row shows active users, the change from the days before, reach and the last time the application was opened. Select an application to see its details. |

The **User lifecycle** groups are:

| Group | What It Means |
|:------|:--------------|
| **Retained** | Used applications in the selected dates and in the days before. |
| **New** | Used an application for the first time in the selected dates. |
| **Reactivated** | Came back in the selected dates after not using applications in the days before. |
| **Inactive** | Used applications before, but not in the selected dates. |

## Application Details

The application view shows the same numbers for one application, and lists the people who opened it.

<img className="screenshot-full img-full" src="/img/security/analytics/app-details.png" alt="Usage Analytics application view with active users, trend, retention rate, reach and the activity chart" />

| Section | What It Shows |
|:--------|:--------------|
| **Active users** | How many people opened this application. The bar splits them into **Retained**, **New** and **Reactivated** users. |
| **Trend** | How much the number of active users went up or down compared with the same number of days before. |
| **Retention rate** | How many people who used this application in the same number of days before also used it in the selected dates. |
| **Reach** | How many of the people who can open this application opened it. For example, if 49 people have access and 39 of them opened it, the reach is 79.6%. People with access are members of a group that can view or edit the application, and workspace admins. |
| **Active users over time** | A chart of this application's active users for each day, week or month. The dashed line, labeled **Previous period**, shows the same number of days before. |
| **App users** | The people who opened this application, and when each person last opened it. You can search by name or email. People who were removed from the workspace stay in the list with a **Removed** tag. |
