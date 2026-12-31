---
id: supported-tools
title: Supported Tools
---

ToolJet MCP gives your coding agent more than 150 tools. You never call them by name: you describe what you want in plain language, and your agent picks the tools it needs. This page lists the tools in version 1.4.0 of the ToolJet MCP server, as a reference for what your agent can do once it's connected.

A few tools depend on how the server runs. The [React Builder tools](#react-builder-apps) and `verify_page_render` work only when the server runs on your machine with a personal access token, and `verify_page_render` also needs Chrome. The tools that set access to pages and queries are turned off on plans without app permissions.

For what these add up to in practice, see the [Overview](/docs/build-with-ai/mcp/overview). To connect a client, see [Setup](/docs/build-with-ai/mcp/setup).

## Workspace and Users

| Tool | What it does |
| --- | --- |
| `list_workspaces` | Lists the workspaces your account belongs to. |
| `use_workspace` | Confirms which workspace the connection is acting on. |
| `list_workspace_branches` | Lists the workspace's branches and whether multi-branching is on, so the agent can work on a feature branch. |
| `list_workspace_folders` | Lists the app folders in the workspace. |
| `list_workspace_apps` | Lists the apps in your workspace. |
| `list_workspace_users` | Lists the users in your workspace, with search, filtering, and pagination. |
| `manage_workspace_users` | Invites a user, updates their name, role, or group assignments, and archives or unarchives them. |
| `invite_workspace_user` | Sends an email invitation to the workspace, with a role and optional groups. |
| `update_workspace_user` | Changes a member's role, adds them to groups, or updates their metadata. |
| `archive_workspace_user` | Archives a member and removes their access to the workspace. |
| `unarchive_workspace_user` | Restores an archived member. |
| `list_workspace_groups` | Lists the workspace's groups, a group's members, its permissions and access rules, and the apps, modules, workflows, and data sources a rule can cover. Requires admin permissions. |
| `manage_workspace_groups` | Creates, renames, duplicates, and deletes custom groups, removes a member from a group, and changes a group's permissions and access rules. |
| `create_workspace_group` | Creates an empty custom group. |
| `rename_workspace_group` | Renames a custom group. |
| `duplicate_workspace_group` | Copies a group with the parts you choose: permissions, members, apps, modules, workflows or data sources. |
| `delete_workspace_group` | Deletes a custom group with its memberships and permissions. |
| `remove_workspace_group_member` | Removes one person from a custom group without removing them from the workspace. |
| `update_workspace_group_permissions` | Changes a group's permission switches. |
| `create_workspace_group_access` | Adds an access rule to a group for a type of resource. |
| `update_workspace_group_access` | Changes a group's access rule. |
| `delete_workspace_group_access` | Deletes a group's access rule. |

## Apps and Pages

| Tool | What it does |
| --- | --- |
| `create_app` | Creates a new app with its first version and home page. |
| `rename_app` | Renames an app. |
| `get_app_summary` | Returns a bounded summary of an app's structure. This is the usual way an agent inspects an app. |
| `get_app` | Returns the complete app definition, including every page and component. |
| `get_app_settings` | Reads the app-wide settings on the current editing version. |
| `update_app_settings` | Updates app-wide visual settings, such as the theme applied to an app. |
| `add_pages` | Adds one or more pages to an app. |
| `update_pages` | Renames pages, updates their sidebar metadata, or changes their order. |
| `delete_page` | Deletes a page and the components on it. |

## App Versions

| Tool | What it does |
| --- | --- |
| `list_app_versions` | Lists an app's versions and environments. |
| `create_app_version` | Creates a new draft version by copying an existing version, then opens it in the editor. |
| `update_app_version` | Renames a version or edits its description. |
| `delete_app_version` | Deletes a version that isn't released and opens another version in the editor. It never deletes the released or only version. |
| `switch_app_version` | Opens another version in the editor, so the agent's next changes go to that version. It doesn't release anything. |
| `switch_app_environment` | Opens the same version in another environment without promoting or releasing it. |
| `promote_app_version` | Promotes a version to staging or production. It doesn't release the app. |
| `release_app` | Releases a specific version so it becomes the app's live version, promoting it through environments first when the workspace requires it. |

## Components and Layout

| Tool | What it does |
| --- | --- |
| `get_component_catalog` | Lists the components available in ToolJet and the properties each one accepts. |
| `add_components` | Places one or more components on a page. |
| `add_component_batches` | Places complete sets of components across several pages at once. |
| `get_component` | Returns the current configuration of a single placed component. |
| `update_components` | Edits placed components in place, changing only the properties named. |
| `update_layout` | Moves and resizes components without changing their properties. |
| `delete_components` | Removes components from a page. |
| `generate_form_schema` | Builds a ready-to-place Form from an existing ToolJet DB table. |
| `generate_edit_contract` | Prepares the field defaults, change events, and save payload for a form that edits an existing record, so only changed fields are sent. |

## Data Sources and Queries

| Tool | What it does |
| --- | --- |
| `list_datasources` | Lists the datasources connected to your workspace. |
| `test_datasource_connection` | Runs ToolJet's own connection test against a connected datasource. |
| `inspect_datasource_schema` | Reads metadata from a connected datasource, such as its schemas and tables. |
| `list_datasource_schemas` | Lists the database schemas in a connected data source. |
| `list_datasource_tables` | Lists the tables, or the API endpoints, in a connected data source. |
| `list_datasource_columns` | Reads the columns of one table. |
| `list_datasource_collections` | Lists the collections in a document database. |
| `list_datasource_datasets` | Lists the datasets in a connected data source. |
| `list_datasource_spreadsheets` | Lists the spreadsheets a connected data source can reach. |
| `list_datasource_sheets` | Lists the sheets in a connected spreadsheet. |
| `list_datasource_tenants` | Lists the tenants available through a connected data source. |
| `get_datasource_endpoint_schema` | Reads the request format of one API endpoint from its specification, without calling it. |
| `get_datasource_query_schema` | Returns the request format a given datasource operation expects. |
| `prepare_sql_discovery_queries` | Drafts read-only SQL for exploring a SQL datasource, without creating or running it. |
| `add_queries` | Creates one or more queries against any connected datasource. |
| `update_query` | Changes an existing query. |
| `delete_query` | Deletes a query. |
| `run_query` | Runs an existing query and returns its result. |
| `run_queries` | Runs up to ten existing queries at once and returns their results. |

## Query Folders

| Tool | What it does |
| --- | --- |
| `list_query_folders` | Lists an app's query folders and the queries in each. |
| `create_query_folders` | Creates one or more query folders. |
| `rename_query_folder` | Renames a query folder. |
| `move_queries` | Moves queries into a folder, between folders or back to the top level, and changes their order. |
| `delete_query_folder` | Deletes a folder. The queries in it move to the top level. |

## ToolJet Database

| Tool | What it does |
| --- | --- |
| `list_tables` | Lists the ToolJet DB tables in your workspace. |
| `get_table_schema` | Returns a table's columns, constraints, defaults, and foreign-key relationships. |
| `create_tables` | Creates one or more ToolJet DB tables. |
| `add_table_column` | Adds a column to an existing table. |
| `drop_table_column` | Removes a column and its stored values. |
| `drop_table` | Deletes a table and all of its rows. |
| `insert_rows_batch` | Adds rows to one or more tables, so a new app has data to show. |

## React Builder Apps

These tools work only when the server runs on your machine with a personal access token.

| Tool | What it does |
| --- | --- |
| `code_app_scaffold` | Creates the React project for an app created with `create_app`. |
| `code_app_read_files` | Lists the project's files, or reads the ones named. |
| `code_app_write_files` | Writes files in the project, such as screens, styles and the app's routes. |
| `code_app_add_dependency` | Adds npm packages to the project, after checking each one. |
| `code_app_data` | Creates the app's ToolJet Database tables, sample rows and queries in one call. |
| `code_app_build` | Builds the app's code and runs its type and security checks. |
| `code_app_install` | Uploads the app's code to ToolJet, creating or updating its screens, and can check that each one renders. |
| `run_app_tests` | Runs the app's tests in a sandbox with no network access. |

## Events and Interactivity

| Tool | What it does |
| --- | --- |
| `add_events` | Wires behavior to a component, query, or page, such as running a query on click or showing a notification. |
| `list_events` | Lists the event handlers on an app. |
| `update_events` | Changes existing event handlers. |
| `delete_event` | Removes an event handler. |
| `add_query_lifecycles` | Sets up standard success and failure behavior for queries, such as refreshing a table after a record is saved. |

## Validation

| Tool | What it does |
| --- | --- |
| `lint_app_spec` | Dry-runs a planned set of changes and reports problems before anything is written. |
| `apply_app_phase` | Applies a set of changes that `lint_app_spec` has already validated. |
| `validate_app` | Checks a saved app's structure and query configuration without running anything. |
| `verify_page_render` | Renders one page or every page of a built app in a headless browser and reports empty text, placeholder values such as `undefined`, clipped text, and overlapping components. |
| `get_runtime_info` | Reports the version of the MCP server you are connected to. |

## Permissions

| Tool | What it does |
| --- | --- |
| `manage_app_permissions` | Inspects, sets, or clears who can access a specific page, query, or component within an app. |
| `list_app_permission_subjects` | Lists the users and groups that access rules in an app can name. |
| `list_app_permission_screens` | Lists a React Builder app's screens and who can open each one. |
| `list_app_permission_queries` | Lists an app's queries and who can run each one. |
| `get_app_resource_permission` | Reads who can access one page, query or component. |
| `set_app_resource_permission` | Limits one page, query or component to selected users or groups. |
| `clear_app_resource_permission` | Removes the limit on one page, query or component, so everyone who can open the app can reach it. |

## Themes

| Tool | What it does |
| --- | --- |
| `list_app_themes` | Lists the themes available in your workspace. |
| `manage_theme` | Creates, updates, or removes workspace themes. |
| `list_workspace_themes` | Lists the workspace's themes, with their full definitions when asked. |
| `create_workspace_theme` | Creates a workspace theme, or reuses an existing one with the same name. |
| `rename_workspace_theme` | Renames a theme. |
| `update_workspace_theme_definition` | Replaces a theme's colors and other settings, which changes every app that uses it. |
| `set_default_workspace_theme` | Makes a theme the workspace default, or removes that status. |
| `delete_workspace_theme` | Deletes a theme. |

## Workflows

| Tool | What it does |
| --- | --- |
| `list_workflows` | Lists the workflows in your workspace. |
| `create_workflow` | Creates a new, empty workflow. It doesn't run or publish it, or set up triggers. |
| `get_workflow` | Returns a workflow's nodes, connections, and query settings. |
| `get_workflow_node_catalog` | Lists the workflow node types the agent can add and the settings each one takes. |
| `get_workflow_capabilities` | Lists the node types available for a workflow version and which connected data sources can be used as queries, AI models, or email. |
| `lint_workflow_spec` | Checks a planned set of workflow changes without saving or running anything. |
| `apply_workflow_spec` | Applies workflow changes that `lint_workflow_spec` has already validated. It doesn't run or publish the workflow. |
| `validate_workflow` | Checks a saved workflow's structure without running it. |
| `delete_workflow_node` | Removes a node and its connections from a workflow. |
| `run_workflow` | Runs a workflow version in a selected environment, with real effects such as writes to your data sources. |
| `get_workflow_execution` | Returns the status of a workflow run and the results of its nodes. |
| `upsert_workflow_edge` | Adds or changes one connection between nodes in a workflow draft. |
| `delete_workflow_edge` | Removes one connection between nodes, keeping the nodes. |
| `upsert_workflow_agent_tool` | Attaches an existing query node to an Agent node as a tool it can call. |
| `set_workflow_inputs` | Sets the workflow's typed inputs. |
| `set_workflow_setup_script` | Replaces the script that runs when the workflow starts. |
| `set_workflow_test_parameters` | Saves the default parameters for test runs. |
| `set_workflow_webhook_parameters` | Sets the parameters of the older webhook trigger. Typed inputs are preferred for new workflows. |
| `preview_workflow_node` | Runs one node against sample state to preview its result. It can run code and write to data sources. |
| `list_workflow_consumers` | Lists the apps and workflows that use a workflow. |

### Workflow Runs, Schedules and Approvals

| Tool | What it does |
| --- | --- |
| `list_workflow_executions` | Lists past workflow runs, with filters. |
| `get_workflow_execution_states` | Reads whether selected runs are queued, running or stopped. |
| `watch_workflow_execution` | Follows a run's live events for up to 30 seconds. |
| `stop_workflow_execution` | Stops one run, cancelling its pending waits and approvals. |
| `list_workflow_schedules` | Lists a workflow's schedules. |
| `get_workflow_schedule` | Reads one schedule. |
| `create_workflow_schedule` | Creates a schedule for a workflow version. New schedules start paused. |
| `update_workflow_schedule` | Changes a schedule. |
| `set_workflow_schedule_active` | Starts or pauses a schedule. |
| `delete_workflow_schedule` | Deletes a schedule and its future runs. |
| `list_upcoming_workflow_runs` | Lists the runs scheduled in the workspace. |
| `list_workflow_approvals` | Lists the approvals you can see. |
| `get_workflow_approval` | Reads one approval from its approval link. |
| `resolve_workflow_approval` | Submits your decision on an approval, which resumes the workflow. |
| `cancel_workflow_approval` | Cancels a pending approval and the rest of that run. |
| `get_workflow_webhook` | Reads a workflow's webhook settings. |
| `set_workflow_webhook_enabled` | Turns the workflow's webhook trigger on or off. |
| `get_workflow_packages` | Reads the JavaScript or Python packages a workflow version uses. |
| `set_workflow_packages` | Replaces a draft's packages and starts building them. |
| `get_workflow_bundle_status` | Reads the status of a package build. |
| `rebuild_workflow_bundle` | Rebuilds a draft's packages. |
| `search_workflow_packages` | Searches the package registry. |
| `get_workflow_package` | Reads a package's details and versions. |

## Tools That Require Confirmation

These tools permanently delete data and can't run unless your agent passes an explicit confirmation. In practice, your agent asks you before using them instead of deciding on its own:

- `delete_page`
- `delete_query`
- `delete_components`
- `delete_app_version`
- `delete_query_folder`
- `delete_workspace_theme`
- `drop_table`
- `drop_table_column`

These tools also need an explicit confirmation: `release_app`, `promote_app_version`, `manage_workspace_users`, `manage_workspace_groups`, `invite_workspace_user`, `update_workspace_user`, `archive_workspace_user`, `unarchive_workspace_user`, `set_app_resource_permission`, `clear_app_resource_permission`, `manage_app_permissions` when it sets or clears access, and `manage_theme` when it deletes a theme.

:::note
Confirmation protects against accidental deletion, not against a request you made deliberately. If you ask your agent to drop a table, it will ask once and then do it.
:::
