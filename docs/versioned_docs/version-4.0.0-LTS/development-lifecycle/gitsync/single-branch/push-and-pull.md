---
id: push-and-pull
title: Push and Pull Commit
sidebar_label: Push and Pull Commit
---

<PlanBadge type="team" />

Pushing sends your changes to the branch in Git. Pulling brings changes from Git back into ToolJet. In single-branch mode both act on the branch your workspace is connected to.

## Push a Commit

You commit directly on the branch, with no pull request in between.

To commit an application, module, or workflow:

1. Open the application in the App Builder, the module in the Module Builder, or the workflow in the workflow editor.
2. Click **Commit** in the header.
3. Enter a commit message.
4. Confirm the commit.

<img className="screenshot-full img-s" src="/img/development-lifecycle/branching/single-branch/push-and-pull/app-builder-git-sync-tabs.png" alt="Commit dialog inside the App Builder showing Push and Pull tabs, with the Push tab active and a commit message field" />

To commit datasource changes:

1. Go to the **Data sources** page.
2. Click **Commit** in the header.
3. Enter a commit message.
4. Confirm the commit.

<img className="screenshot-full img-s" src="/img/development-lifecycle/branching/shared/workspace-commit-modal.png" alt="Push commit modal with a commit message field limited to 50 characters" />

**Commit** only re-pushes resources that Git already tracks. A resource that has never been committed uses a separate first-time flow, refer to [Sync Unsynced Resources](./sync-resources.md).

### Scope of a Push

A push covers the resource you are pushing plus the resources it needs to run. There is no action that pushes everything at once.

| Where you push from | What is pushed |
|:--------------------|:---------------|
| **App Builder** | The application, plus the modules, workflows, and datasources it depends on |
| **Module Builder** | The module, plus the resources it depends on |
| **Workflow editor** | The workflow, plus the workflows and datasources it depends on |
| **Data sources** page | Datasource changes |

Dependent resources travel with the resource so it does not arrive in Git in a broken state.

### What Is Committed

Applications, modules, workflows, datasources, and folder assignments are written to Git.

#### Applications and Modules

An application is committed with the pages, components, queries, and events of its draft version. A module is committed the same way. A [React Builder](../../../app-builder/react-builder/overview.md) application also commits its code, in a `code/` folder beside the application definition.

#### Datasources

Datasource credentials are handled carefully so that connecting several instances to one repository does not move secrets between them.

| Value | Written to Git |
|:------|:---------------|
| Non-encrypted datasource configuration, such as a host or port | Yes |
| An encrypted field backed by a workspace constant | The reference only, for example `{{constants.db_password}}` |
| An encrypted field with a value typed directly | No |
| Runtime authentication artifacts, such as OAuth tokens | No |

Pulling follows the same rule in reverse. A workspace constant reference from Git updates the local value, non-encrypted values from Git overwrite local ones, and a directly entered credential is never overwritten by a pull.

:::info
Use [workspace constants](../../../security/constants/constants.md) for credentials you want to travel with the repository. Constants resolve per environment, so the same reference points at the development value on one instance and the production value on another. Anything typed directly into a datasource field stays on the instance where it was entered.
:::

#### Workflows

A workflow is committed with its nodes and their queries. Some workflow settings are not written to Git, so a push or a pull does not change them.

| Setting | Written to Git |
|:--------|:---------------|
| Nodes and their queries | Yes |
| Whether the webhook trigger is enabled | Yes |
| The webhook API token | No |
| Whether the workflow is enabled, set with the **Enable** toggle in the workflow editor header | No |
| Schedules | No |

If you connect more than one instance to the repository, each instance has its own webhook API token and schedules. Create the schedules on each instance that runs the workflow.

#### ToolJet Database Tables

ToolJet Database tables are not committed on their own. When you push an application, the schema of each table that its queries use is committed with it. The rows in the table are not committed.

When you pull the application into a workspace, ToolJet looks for a matching table:

| In the workspace | What ToolJet does |
|:-----------------|:------------------|
| The same table is already in the workspace, because it was pushed from there or pulled before | Uses that table. Column changes in Git are not applied to it. |
| A different table has the same name | Creates a new table named `<table name>_<timestamp>` and points the application's queries at it |
| No table has that name | Creates the table with the columns from Git |

A new table is created empty, in the development environment.

## Pull a Commit

Pull before you start editing. Everyone works on the same branch, so Git holds only the latest commit, and pushing from an out-of-date copy replaces whatever a teammate committed before you.

### Scope of a Pull

What a pull brings in depends on where you start it:

| Where you pull from | What is pulled |
|:--------------------|:---------------|
| **Dashboard header**, on the **Applications**, **Workflows**, **Data sources**, or **Modules** page | Everything on the branch: every application, module, workflow, datasource, and folder assignment |
| **App Builder** | Only that application, plus the modules, workflows, and datasources it needs to run |
| **Module Builder** | Only that module, plus the resources it needs to run |
| **Workflow editor** | Only that workflow, plus the resources it needs to run |

Pull from a builder when one application is ready to test or release. Pull from the dashboard when you want the whole branch, for example when setting up a fresh instance.

### Pull From the Dashboard

1. Click **Pull** in the header.
2. Confirm the pull.

<img className="screenshot-full img-s" src="/img/development-lifecycle/branching/single-branch/push-and-pull/dashboard-pull-modal.png" alt="Pull commit dialog opened from the dashboard, noting that the latest commit across all resources in the branch will be pulled" />

A dashboard pull runs as a background job and notifies you when it finishes. Applications, folders, and datasources update automatically once it completes.

:::warning
Pulling removes applications, modules, and workflows that are no longer present in Git, and deactivates datasources that are no longer present.
:::

### Pull From the Builder

1. Open the application in the App Builder, the module in the Module Builder, or the workflow in the workflow editor.
2. Open the GitSync action in the header and switch to the **Pull** tab.
3. Choose the **Latest commit**, or a saved version.
4. Confirm the pull.

## Versions

Saving a version locks it and creates a tag in the Git repository. A saved version cannot be edited or renamed, and it becomes available to promote through environments and release.

Each application has one draft, which is what you edit. Saving a version creates a new draft so there is always something to work on. Refer to [Version Control with Git](../versioning.md) for how drafts, saved versions, and Git tags relate to each other.

### Pull a Saved Version

Every saved version is tagged in Git when it is saved, so it can be restored later or brought into another instance. This is how a version moves from a development instance to staging or production.

There are two ways to pull one.

**From the version dropdown**, which also shows you what exists in Git but not here:

1. Open the version dropdown in the App Builder header.
2. Click **Refresh**. ToolJet checks Git for versions of this application.
3. Any version that is in Git but not in this workspace is added to the list.
4. Hover that version and click **Pull**.

<img className="screenshot-full img-s" src="/img/development-lifecycle/branching/single-branch/push-and-pull/version-dropdown-pull.png" alt="Version dropdown with a Refresh control, showing a version that exists in Git but not in the workspace with a Pull button beside it" />

Versions are listed per environment, so switch the **Development**, **Staging**, and **Production** tabs to see what is available in each.

**From the GitSync dialog**, when you want to choose between the latest commit and a version in one place:

1. Open the GitSync action in the App Builder header and switch to the **Pull** tab.
2. Choose the version from the **Version** list.
3. Confirm the pull.

<img className="screenshot-full img-s" src="/img/development-lifecycle/branching/single-branch/push-and-pull/pull-tab-version-picker.png" alt="Pull tab of the GitSync dialog with a saved version selected in the Version list" />

A version that already exists in the workspace is not pulled again.

:::info
Pulling a saved version does not affect your current draft, which continues to track the latest commit on the branch.
:::

## Conflicts

If ToolJet finds a duplicate name or slug between your workspace and the incoming changes, the operation stops before anything is written and a dialog explains what clashed. Refer to [Resolving Conflicts](../troubleshooting/resolving-conflicts.md).
