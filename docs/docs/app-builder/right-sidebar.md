---
id: components-library
title: Components Library
---

The **Components Library** on the right sidebar contains all of the available components. Use this to drag-and-drop a component from the library to the canvas. It organizes components into sections and you can enter a search term to quickly find a component you need.

<div style={{textAlign: 'center'}}>

<img className="screenshot-full" src="/img/v2-beta/app-builder/rightsidebar/librarynew.png" alt="App Builder: Component library- right sidebar"/>

</div>

:::tip
Check the **[Components Catalog](/docs/widgets/overview)** to know more about specific component.
:::

## Properties Panel

The Properties Panel contains all the available settings for the selected component and is where you **set values**, **update component names**, and **create event handlers**. The Properties Panel organizes settings into different sections, such as **Properties** and **Styles**. 

To open the Properties Panel, click on the **[component handle](/docs/app-builder/canvas#arrange-components)** that is present on the top of the component including **⚙️ + Component Name** and the Properties Panel will open up on the right side.

<div style={{textAlign: 'center'}}>

<img className="screenshot-full" src="/img/v2-beta/app-builder/rightsidebar/configinspector.gif" alt="App Builder: Component library- right sidebar"/>

</div>


### Bindings in component fields

Use `{{ }}` bindings to read app values in properties and styles. Start an empty binding to browse namespaces such as `components` and `queries`. As you type, the suggestion list shows matching names and their current values or item counts. Select a row with a chevron to browse its keys.

After you focus a field, CodeHinter underlines certain errors in red and warnings in amber. Warnings can point out unknown component keys and action arguments with the wrong type. The warning menu lets you ignore a warning across this app. In the Runtime Drawer's **Debugger**, use **Reset** to restore the current app's ignored warnings, or use **Binding warnings** to toggle all warnings in this browser. Errors stay visible. Hover over the underline to see the message. When there is one close match, **Change to …** replaces just the flagged name. Use Undo to restore the previous value.

The preview appears beside a focused binding and hides while the suggestion list is open. It shows the resolved value or the top error. **What the app said** reveals the original evaluation error when one is available. Hover over a reference to inspect that part of the path. **Open in Inspector** opens the matching value in the Runtime Drawer.
