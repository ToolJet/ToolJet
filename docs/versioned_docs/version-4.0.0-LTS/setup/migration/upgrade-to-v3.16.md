---
id: upgrade-to-v3.16
title: ToolJet 3.16 Migration Guide
slug: /setup/upgrade-to-v3.16/
---

import { Checklist, Shift } from '@site/src/components/DeployOverview';

ToolJet 3.16 brings new features and platform updates. None of them break your apps, but a few change layouts, so it's worth checking your apps after the upgrade. This guide sums up what changed and what to look at.

:::tip Before upgrading
Read this guide, and try the upgrade on a staging instance to see the layout differences. If you self-host, set the audit log retention you want in your environment variables.
:::

<Checklist id="upgrade-to-v3.16" title="What to check after upgrading" items={[
  ['header', 'Apps that hid the app header: the header now shows, so check the layout', '#app-builder-changes'],
  ['dark-mode', 'Apps with a hidden page menu: add a button with the **Toggle App Mode** action, if people switch dark mode', '#app-builder-changes'],
  ['menu', 'Page menus: icons stay visible when collapsed, and **Text only** and **Icon only** menus no longer collapse', '#app-builder-changes'],
  ['branding', 'Branding: the logo and title now sit side by side in the page menu', '#app-builder-changes'],
  ['audit', 'Self-hosted: set `AUDIT_LOG_RETENTION_PERIOD` if 90 days doesn’t suit you', '#platform-changes'],
  ['groups', 'LDAP and SAML: manage group sync in the UI from now on', '#group-synchronization-migration-only'],
]} />

## Suggested Updates {#suggested-updates-medium-severity}

These changes improve layouts and usability, and may need small adjustments, depending on how your apps are built.

### App Builder Changes {#app-builder-changes}

| Area | Change |
| :--- | :--- |
| App header | The **Hide app header** option is deprecated, and is now part of the Page & Navigation features. If you hid the app header, it now shows, so make sure your layout allows for it. |
| Dark mode and header | The **Toggle App Mode** icon disappears when the page menu is hidden. **Workaround:** use a Button with the **Toggle App Mode** action. |
| Page menu, **Text and icon** | Icons now stay visible when the menu is collapsed. They didn't before, which may slightly change your layout. |
| Page menu, **Text only** and **Icon only** | These page menus can no longer be collapsed. If your layout relied on collapsing them, it may need adjusting. |
| Branding | The app logo and title now appear side by side, in the top-left corner of the page menu. The separate top bar that held them is gone, which may change how your layout and branding look. |

### Platform Changes {#platform-changes}

Audit logs record everything people do in your ToolJet account. How long they're kept depends on your deployment:

| Deployment | Audit log retention |
| :--- | :--- |
| ToolJet Cloud | No change: audit logs are kept for 90 days. |
| Self-hosted | Audit logs are now kept for 90 days by default. To change it, set `AUDIT_LOG_RETENTION_PERIOD` in your environment variables, for example `AUDIT_LOG_RETENTION_PERIOD=90`. |

#### Group Synchronization (Migration Only) {#group-synchronization-migration-only}

Group synchronization for LDAP and SAML has moved from **environment variables** to **settings in the UI**.

<Shift
  from="Before 3.16"
  to="ToolJet 3.16"
  before="`DISABLE_LDAP_GROUP_SYNC=true` and `DISABLE_SAML_GROUP_SYNC=true` turned group sync off when people signed in."
  after="Both variables are kept only for backward compatibility while you migrate, and have no effect on new installations. After upgrading, manage group sync in the UI."
/>

## Minor Component Changes {#minor-component-changes-low-severity}

These changes may shift things slightly, and need no action unless they affect your layout.

| Component | What changed |
| :--- | :--- |
| Container | Updated padding. It may slightly change the alignment of tightly placed children, such as headers or cards. |
| File Picker | A new design, with file size limits, list titles and clearer feedback. |
| Tab | Small polish to tab headers, including alignment and spacing. |
| List View | Slightly adjusted padding on each record, to match other layout components. |
| Form | Revised internal padding, to match the updated container spacing. |
| Table | A horizontal scrollbar for content that overflows. The scrollbar is also wider, so it's easier to use. |
| Daterange Picker | A modern calendar popup, with clearer grouping and date selection. |
| Steps | Updated padding and width for the step indicators, for better alignment in multi-step forms. |
| Image | A cleaner, more informative fallback for broken images. |
| Dividers | No more side padding on horizontal and vertical dividers, so they look slightly longer. |
| Canvas | When the page menu expands, the canvas now shrinks more predictably, so the layout isn't clipped. |
| Page menu, icon style | A hamburger menu icon replaces the pin icon, to show that it toggles the collapsed menu. |
