---
id: pages
title: Pages and Navigation
---

ToolJet allows the creation of multi-page applications, helping you break your application into different sections. Instead of building everything on a single screen, you can create separate pages to organize different functionalities or enable navigation within your application.

You can add the following items to the navigation menu in ToolJet:

1. **New Page**: Create new pages to support multi-page applications and organize functionalities more effectively.
2. **Web Pages**: Add external URLs to the navigation menu to redirect users to specific webpages.
3. **ToolJet Application**: Link to one released ToolJet application in the same workspace, or list every released application that each user can open.
4. **Custom Navigation**: Add any custom navigation using the OnClick event and available actions. Items of this type cannot be set as the home page or disabled.
5. **Nav Group**: Group related navigation items together to simplify navigation in complex applications. For example, all admin-related items can go under one group, and user-related items under another.

This guide discusses how pages and the navigation menu work, how to create new navigation items, and manage them.

## Pages Panel

You manage pages and configure the navigation menu from the **Pages** panel in the left sidebar. To open it, do one of the following:

- Click the **Pages** icon in the left sidebar.
- Click an empty area of the navigation menu on the canvas.
- Hover over the navigation menu on the canvas and click the edit icon next to the **Page and nav** label.

When you click a page or nav item in the panel, its settings open in the right sidebar.

The panel has two tabs:

- **Properties**: Contains the **Pages and menu** section and the **Header and navigation** section.
  - In **Pages and menu**, you add and manage pages and nav items.
  - In **Header and navigation**, you configure the [app header](#app-header) and the [navigation menu](#navigation-menu).
- **Styles**: Customize the colors and pill radius of the navigation menu.

<img className="screenshot-full img-s" src="/img/app-builder/multi-page/pages-and-navigation-panel-v2.png" alt="Pages panel with the Properties tab open" />

## Page Properties

Each page in ToolJet comes with properties that define its identity and behavior. These properties help in organizing, referencing, and securing pages within your application.

<img className="screenshot-full img-s" src="/img/app-builder/multi-page/dropdown-v2.png" alt="Page options menu in the Pages panel"/>

### Name

A display name for the page, shown in the application's navigation menu. It is also used to reference the page within the ToolJet application. You can optionally add an icon to make the page easier to identify in the menu. To change the name or icon, click the page in the **Pages** panel. The **Edit page** panel opens in the right sidebar.

<img className="screenshot-full img-s" src="/img/app-builder/multi-page/page-name-v2.png" alt="Edit page panel with the page name, handle and icon"/>

### Handle

The page handle is a unique identifier used to generate a shareable URL for the page. It is appended as a slug to the end of your application URL. By default, it's auto-generated from the page name. You can change it in the **Edit page** panel.

### Home Page

The home page is the default landing page when the app launches. Only one page can be designated as the home page in your application. It cannot be deleted, disabled, or hidden from the page menu. To mark a page as the home page, click the kebab menu (three dots) next to the page and select **Mark as home**. You can also turn on **Mark as home** in the **Edit page** panel.

### Permissions

<PlanBadge type="enterprise" />

Page permissions control who can access a particular page. You can choose to:

- Allow access to all users with application access
- Restrict access to selected users
- Restrict access to selected [user groups](/docs/user-management/role-based-access/user-roles)

To configure page permissions:

1. Click the page in the **Pages** panel. The **Edit page** panel opens.
2. Click the **⋮** menu at the top of the panel and select **Page permission**.
3. Select a permission option.

### Disable Page

**Disable Page** allows you to disable a page, making it inaccessible in the released application. A page marked as Home cannot be disabled.

### Hide Page on Navigation Menu

You can hide a page from the navigation menu in the released application. However, hidden pages can still be accessed using the Switch Page action or by navigating directly to the page URL. Pages set as Home cannot be hidden.

To hide a page conditionally, open the page's **Edit page** panel and click the **fx** button next to **Hide this page on navigation**. Enter an expression that resolves to `true` or `false`, for example `{{!globals.currentUser.groups.includes("admin")}}`. The page's visibility updates when the values the expression references change. A hidden or disabled page can't be marked as the home page.

### Page Indicators

Icons next to an item in the pages panel show its state. Hover over an icon to see what it means:

- A home icon marks the app's home page.
- A skip icon marks a disabled page.
- An eye-off icon marks an item hidden from the navigation menu.
- A lock icon marks a page with page permissions applied.

Nav items also show their type next to the name: **App**, **All apps**, **URL**, or **Custom**.

## Header and Navigation Menu

### App Header

The app header section allows you to control what is displayed in the application’s header.

<img className="screenshot-full img-l" src="/img/app-builder/multi-page/app-header-v2.png" alt="App header with the logo, app title and top navigation menu"/>

- **Title**: Set a title for the application. This will be displayed in the app header. It defaults to the app name, can't be empty, and can be up to 32 characters long.

#### Show or Hide the App Title and Logo

<PlanBadge type="team" />

- **Show app title**: Toggle this on to display the app title in the header. The logo is controlled separately by **Show logo**.
- **Show logo**: Toggle this on to display the application logo. You can update the logo from the [white labeling](/docs/tj-setup/org-branding/white-labeling/) settings.

### Navigation Menu

The **Navigation Menu** lets users navigate between pages, external web pages, and other ToolJet applications in your application. You can customize how it looks and works, or even hide certain pages from it.

#### Hide Navigation Menu
Toggle **Hide navigation menu** on to hide the navigation items. It's off by default. Users can still navigate using events and page URLs. The app header stays visible unless you also turn off **Show app title** and **Show logo**.

To hide the menu conditionally, click **fx** and enter an expression that returns `true` or `false`, for example `{{!globals.currentUser.groups.includes('admin')}}`.

When the navigation menu is hidden, the **Position**, **Style**, and **Collapsible** options aren't shown.

#### Position
Choose whether to display the navigation menu at the **Top** or on the **Side** of the application. The default is **Side**.

**Top Navigation Menu** <br/>
<img className="screenshot-full img-full" style={{ marginBottom:'15px' }} src="/img/app-builder/multi-page/top-nav-v2.png" alt="Released application with the navigation menu at the top"/>

**Side Navigation Menu** <br/>
<img className="screenshot-full img-full" src="/img/app-builder/multi-page/side-nav-v2.png" alt="Released application with the navigation menu on the side"/>

#### Style

Choose how navigation items are displayed. The default is **Text and icon**.

| Style | Top | Side |
|:------|:---:|:----:|
| **Text and icon** | Yes | Yes |
| **Text only** | Yes | Yes |
| **Icon only** | No | Yes |

If you switch the position from **Side** to **Top** while **Icon only** is selected, the style changes to **Text and icon**. With **Icon only**, the side menu always shows as a collapsed icon rail.

#### Collapsible

Available only when **Position** is **Side** and **Style** is **Text and icon**. Set it to **True** (default) to show a button at the bottom of the side menu that lets users collapse it to icons and expand it again. Set it to **False** to keep the side menu always expanded. The top navigation menu can't be collapsed.

## Page Header and Footer

<PlanBadge type="team" />

Each page can have its own header and footer. These areas sit above and below the page canvas, and you use them for content that should stay visible on that page, such as a logo, a title, or action buttons. Header and footer settings and content are configured per page.

<img className="screenshot-full img-s" src="/img/app-builder/multi-page/page-header-footer-settings-v2.png" alt="Edit page panel with the Page header and Page footer settings" />

### Enable the Header or Footer

1. In the **Pages** panel, click the page. The **Edit page** panel opens in the right sidebar.
2. Under **Page header**, turn on **Show on desktop**, **Show on mobile**, or both.
3. Under **Page footer**, turn on **Show on desktop**, **Show on mobile**, or both.

**Show on desktop** applies to the desktop layout and **Show on mobile** applies to the mobile layout, so you can, for example, show a footer only on mobile. Both are off by default for new pages.

### Add Components

Drag components into the **App header** or **App footer** area on the canvas, the same way you add them to the page. The header stays at the top of the page and the footer stays at the bottom while users scroll.

### Style the Header or Footer

Click an empty area of the header or footer on the canvas to open the **App header** or **App footer** panel in the right sidebar.

| Property | Description |
| -------- | ----------- |
| Background | Background color of the header or footer. Defaults to the theme's surface color. |
| Border | Color of the header's bottom border or the footer's top border. Defaults to the theme's weak border color. |
| Height | Height in pixels, in steps of 10. Default: `60`. |

## Event Handlers

The Page Event Handler lets you trigger actions automatically when a page loads. Use it to prepare data, set default values, or run any required logic.

For example, it can run a query to fetch the latest data from the database and populate it in a table component. This ensures the page is ready with up-to-date information whenever it is loaded.

<img className="screenshot-full img-l" src="/img/app-builder/multi-page/page-event-v2.png" alt="On page load event handler in the Page events section"/>

## Exposed Variables

Exposed variables are values from a page that can be accessed throughout the application. These include default page-level values like page name, page ID, and page handle. In addition to the default ones, custom page variables can also be defined and accessed as exposed variables.

| Variable  | Description | How To Access |
| ----------- | ----------- | ------------- |
| handle | Represents the slug of the page within the app. It is automatically set when a page is created, but can be [renamed](#handle) from the page options. | `{{page.handle}}`|
| name | Indicates the name of the page. | `{{page.name}}` |
| id | Each page in the ToolJet application receives a unique identifier upon creation. | `{{page.id}}` |
| variables | Variables object contains all the variables created for a specific page using the [Set Page Variable](/docs/actions/set-page-variable) action.  | `{{page.variables.<pageVariableName>}}`, where `<pageVariableName>` refers to the variable name. |

## Manage Navigation Item

### New Page

You can add a new page to organize the application navigation or to separate different parts of your app. To add a new page, click the **+ New page** button at the bottom of the **Pages** panel. ToolJet adds a page named **Page 1**, or the next free number, and opens its settings in the right sidebar. You can change the name there.

<img className="screenshot-full img-s" src="/img/app-builder/multi-page/new-page-v2.png" alt="New page added to the Pages panel"/>

### Web Page

To link an external web page to the navigation menu, click the kebab menu (three dots) next to the **+ New page** button, then select **Add nav item with URL**.
Enter a **Label** and provide the URL. You can also choose whether to open the web page in a new tab or in the same tab, and optionally select an icon for the navigation item.

<img className="screenshot-full img-s" src="/img/app-builder/multi-page/webpage-v3.png" alt="Edit nav item panel for a URL nav item"/>

### ToolJet App

You can link other ToolJet applications from the navigation menu. To add a ToolJet application item:

1. Click the kebab menu (three dots) next to the **+ New page** button.
2. Select **Add ToolJet app**. The item's settings open in the right sidebar.
3. Under **Scope**, select **Single app** or **All released apps**.

#### Single App

A **Single app** item links to one application. Enter a **Label** and select the application from **Select app**. The list shows the released applications in the same workspace. The current application isn't in the list, because a nav item can't link to its own application.

You can also choose whether to open the application in a new tab or in the same tab, and optionally select an icon for the navigation item. If the linked application is deleted or has no released version, the item shows an error.

<img className="screenshot-full img-s" src="/img/app-builder/multi-page/tooljet-app-v3.png" alt="Edit nav item panel with the Single app scope selected"/>

#### All Released Apps

An **All released apps** item adds a link to each released application in the workspace. The list is built when your users open the application, and each user sees only the released applications they can open. The current application is never listed. Applications are sorted by name.

In the pages panel, the item is shown as **All Apps**. An application can have only one **All released apps** item, so after you add one, this scope is disabled for other items.

<img className="screenshot-full img-s" src="/img/app-builder/multi-page/all-released-apps.png" alt="Edit nav item panel with the All released apps scope selected"/>

| Setting | Description |
|:--------|:------------|
| **Group by folder** | When you turn this on, each dashboard folder becomes a group in the navigation menu, and applications without a folder are listed after the groups. Your users see only the folders they can see on the dashboard. Applications in other folders are listed without a folder. Off by default. |
| **Open app in** | Opens each application in a **New tab** or in the **Same tab**. |
| **Hide these items on navigation** | When you turn this on, all the application links are hidden. To hide only some applications, use an expression. See [Hide Applications With an Expression](#hide-applications-with-an-expression). |

:::note
If you place the item inside a nav group, the applications are listed without folders, because nav groups can't contain other groups.
:::

<img className="screenshot-full img-full" src="/img/app-builder/multi-page/all-released-apps-menu.png" alt="Released application with the navigation menu grouped by folder"/>

#### Hide Applications With an Expression

Click the **fx** button next to **Hide these items on navigation** and enter an expression. The expression is evaluated for each application, and the application is hidden if the expression returns `true`. The expression can use these values:

| Variable | Description |
|:---------|:------------|
| `app.id` | ID of the application. |
| `app.name` | Name of the application. |
| `app.folder_id` | ID of the application's folder, or `null` if it isn't in a folder. |
| `app.folder_name` | Name of the application's folder, or `null` if it isn't in a folder. |

For example, `{{app.folder_name === "Finance"}}` hides the applications in the **Finance** folder. If the expression returns an error for an application, that application is hidden.

The `app` variable is available only in an **All released apps** item. If a **Single app** item's expression uses `app`, the item stays hidden.

#### Public Applications

The list also includes the workspace's public released applications. If your application is public, visitors who aren't signed in to the workspace see only the public applications, as a flat list. Folders aren't shown to them, so **Group by folder** and expressions that use `app.folder_id` or `app.folder_name` don't apply.

### Custom Navigation

To add a custom navigation item to the navigation menu, click the kebab menu (three dots) next to the **+ New page** button, then select **Add custom nav item**. Enter a **Label** and optionally select an icon for the navigation item. You can then configure the **On Click** event handler to trigger any available action when the item is clicked.

Items of this type cannot be set as the home page or disabled.

<img className="screenshot-full img-s" src="/img/app-builder/multi-page/custom-nav-v3.png" alt="Edit nav item panel for a custom nav item with an On click event"/>

### Nav Group

<PlanBadge type="team" />

Related navigation items can be grouped together using a nav group. To add a new nav group, click the kebab menu (three dots) next to the **+ New page** button, then select **Add nav group**. ToolJet adds a group named **Group 1**, or the next free number. You can then drag items into the group. To rename the group or add an icon, click the kebab menu next to it and select **Edit group details**.

<img className="screenshot-full img-s" src="/img/app-builder/multi-page/new-group-v3.png" alt="Add new nav item menu with the Add nav group option"/>

A group appears in the released app's navigation menu only if it contains at least one page that isn't disabled and isn't hidden. You can hide a group itself with **Hide this item on navigation** in its group details.

### Page and Group Actions

To change a page or nav item's settings, click it in the **Pages** panel. Its settings open in the right sidebar.

Click the kebab menu (three dots) next to a page or nav item to see these options:

- **Mark as home**: Sets the page as the home page. Available for pages only.
- **Duplicate page**: Creates a copy named `<name> (copy)` with the handle `<handle>-copy` and opens it. The copy includes the page's components, event handlers, visibility settings, and page header and footer.
- **Delete page**: Deletes the item. The home page can't be deleted.

The **⋮** menu at the top of the **Edit page** panel also has **Go to page**, **Duplicate page**, **Page permission**, and **Delete page**. **Page permission** restricts who can access the page. See [Permissions](#permissions).

An **All Apps** item can only be edited or deleted. It can't be duplicated or restricted with page permissions.

The kebab menu next to a nav group has these options:

- **Edit group details**: Rename the group, change its icon, or hide it.
- **Duplicate group**: Creates a copy of the group and all the pages in it, with `(copy)` added to each name.
- **Delete group**: Opens a confirmation dialog. Click **Delete** to remove only the group and move its pages out of it, or **Delete group and pages** to remove the group along with its pages. A group that contains the home page can't be deleted together with its pages.
