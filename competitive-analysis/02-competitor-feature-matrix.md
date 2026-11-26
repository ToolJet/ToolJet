# Competitive feature matrix

**Scope.** The rows compare individual tasks or behaviors. A user may accomplish a task through a native control, a recipe, an optional component pack or a different editor. The cells name those distinctions where the evidence permits. Retool Classic, current Retool Apps and Retool Mobile have separate contracts. Appsmith responsive widgets are an invite-only Business/Enterprise alpha. Superblocks’ classic component catalog and Clark React apps, and Windmill’s low-code and full-code editors, likewise describe separate surfaces.

**Reading the matrix.** F = fully implemented for the stated scope on ToolJet, or explicitly documented on a competitor. L = implemented but limited, including a named adjacent scope or manual recipe. P = partially implemented. B = gated flag, beta or alpha. E = enterprise/paid-only where documented. W = work in progress or on another development/release branch. M = missing on the inspected ToolJet surface. U = unable to verify. An unqualified F carries no guarantee of GA in every plan or release. An empty evidence set for a competitor produces U. A dependency’s licensed capability is marked separately from a verified platform control. Source IDs at the right identify the documentation or observation for the individual non-U cells by platform. The linked code area and [inventory](01-tooljet-capability-inventory.md) establish the ToolJet baseline. Secondary sources in that column identify alternatives outside the six primary competitors.

## Components

| Category | Feature | ToolJet | Retool | Appsmith | Superblocks | UI Bakery | Budibase | Windmill | Evidence references |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Components | Interactive data grid | F | F | F | F | F | F | F | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [rt145](09-sources.md#rt145) · [as454](09-sources.md#as454) · [BS07](09-sources.md#bs07) · [ui274](09-sources.md#ui274) · [bu131](09-sources.md#bu131) · [wm98](09-sources.md#wm98) |
| Components | Client filters and field operators | F | F | F | F | F | F | F | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [rt48](09-sources.md#rt48) · [as46](09-sources.md#as46) · [BS06](09-sources.md#bs06) · [ui18](09-sources.md#ui18) · [bu119](09-sources.md#bu119) · [wm40](09-sources.md#wm40) |
| Components | Builder default filters and typed filter inputs | W | F | U | U | U | U | U | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [rt48](09-sources.md#rt48) |
| Components | Personal named table views across sessions | P | L · manual | B · menu; persistence U | U | U | U | U | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [as400](09-sources.md#as400) · [B08](09-sources.md#b08) · [B06](09-sources.md#b06) · [B04](09-sources.md#b04) |
| Components | Resize or reorder columns during a session | F | F | B · alpha | F | U | F | U | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [rt46](09-sources.md#rt46) · [BS06](09-sources.md#bs06) · [as400](09-sources.md#as400) · [bu131](09-sources.md#bu131) |
| Components | Hierarchical row grouping with count | M | L · grouping | B · alpha | U | U | U | L · licensed library | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [rt51](09-sources.md#rt51) · [as400](09-sources.md#as400) · [BW07](09-sources.md#bw07) · [BD01](09-sources.md#bd01) · [B01](09-sources.md#b01) |
| Components | Pivot columns dynamically | U | U | U | U | U | U | L · tier | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [wm40](09-sources.md#wm40) |
| Components | Expandable row details | F | F | L · recipe | U | U | U | U | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [rt51](09-sources.md#rt51) · [as41](09-sources.md#as41) |
| Components | Editable cells with change set | F | F | F | U | F | F | L · editable grid | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [rt145](09-sources.md#rt145) · [as457](09-sources.md#as457) · [ui279](09-sources.md#ui279) · [bu131](09-sources.md#bu131) · [wm98](09-sources.md#wm98) · [BW07](09-sources.md#bw07) |
| Components | Select many rows and perform an action | F | F | F | U | F | F | U | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [rt51](09-sources.md#rt51) · [as454](09-sources.md#as454) · [ui279](09-sources.md#ui279) · [bu131](09-sources.md#bu131) |
| Components | Conditional cell formatting | F | F | F | U | F | F | U | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [rt47](09-sources.md#rt47) · [as455](09-sources.md#as455) · [ui280](09-sources.md#ui280) · [bu131](09-sources.md#bu131) |
| Components | Virtualized rendering | F | U | U | U | U | U | F | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [wm40](09-sources.md#wm40) |
| Components | Server-side pagination | F | F | F | F | F | U | L · infinite grid | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [rt50](09-sources.md#rt50) · [BS06](09-sources.md#bs06) · [as60](09-sources.md#as60) · [ui38](09-sources.md#ui38) · [wm98](09-sources.md#wm98) · [BW07](09-sources.md#bw07) |
| Components | Pinned columns | F | F | F | U | U | L · display column | L · builder-configured | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [rt46](09-sources.md#rt46) · [as454](09-sources.md#as454) · [bu131](09-sources.md#bu131) · [wm98](09-sources.md#wm98) |
| Components | Operator multi-column sort | P | F | U | U | U | U | U | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [rt46](09-sources.md#rt46) |
| Components | Keyboard traversal of editable cells | P | L · limited | U | U | U | U | L · configuration | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [B13](09-sources.md#b13) · [wm40](09-sources.md#wm40) |
| Components | Export filtered rows | W | F | B · alpha | U | U | U | U | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [B10](09-sources.md#b10) · [as400](09-sources.md#as400) |
| Components | Export only selected rows | F | U | B · alpha | U | U | U | U | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [as400](09-sources.md#as400) · [B43](09-sources.md#b43) |
| Components | Rectangle paste from spreadsheet into editable cells | U | U | U | U | U | U | L · tier | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [wm40](09-sources.md#wm40) |
| Components | Undo last batch of saved edits | U | U | U | U | U | U | U | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) |
| Components | Form validation and dynamic rules | F | F | F | U | F | F | U | [ToolJet](../frontend/src/AppBuilder/Widgets/Form/Form.jsx) · [rt63](09-sources.md#rt63) · [as429](09-sources.md#as429) · [ui34](09-sources.md#ui34) · [bu151](09-sources.md#bu151) |
| Components | Conditional fields | F | F | F | U | F | F | U | [ToolJet](../frontend/src/AppBuilder/Widgets/Form/Form.jsx) · [rt59](09-sources.md#rt59) · [as429](09-sources.md#as429) · [ui44](09-sources.md#ui44) · [bu161](09-sources.md#bu161) |
| Components | Editable schema-driven forms | F | F | F | U | F | F | F | [ToolJet](../frontend/src/AppBuilder/Widgets/Form/Form.jsx) · [rt61](09-sources.md#rt61) · [as434](09-sources.md#as434) · [ui236](09-sources.md#ui236) · [bu105](09-sources.md#bu105) · [wm22](09-sources.md#wm22) |
| Components | Form with validated steps | P | F | L · recipe | U | L · recipe | F | F · legacy stepper | [ToolJet](../frontend/src/AppBuilder/Widgets/Form/Form.jsx) · [rt73](09-sources.md#rt73) · [as53](09-sources.md#as53) · [ui108](09-sources.md#ui108) · [bu106](09-sources.md#bu106) · [BW08](09-sources.md#bw08) |
| Components | Chart with bound data | F | F | F | U | F | F | F | [ToolJet](../packages/widget-definitions/src/widgets) · [rt41](09-sources.md#rt41) · [BW08](09-sources.md#bw08) · [as418](09-sources.md#as418) · [ui208](09-sources.md#ui208) · [bu142](09-sources.md#bu142) |
| Components | Containers with nested components | F | F | F | U | F | F | F | [ToolJet](../packages/widget-definitions/src/widgets) · [rt74](09-sources.md#rt74) · [BW08](09-sources.md#bw08) · [as422](09-sources.md#as422) · [ui214](09-sources.md#ui214) · [bu115](09-sources.md#bu115) |
| Components | Repeaters or bound lists | F | F | F | U | F | F | F · legacy | [ToolJet](../packages/widget-definitions/src/widgets) · [rt79](09-sources.md#rt79) · [as435](09-sources.md#as435) · [ui248](09-sources.md#ui248) · [bu94](09-sources.md#bu94) · [BW08](09-sources.md#bw08) |
| Components | Calendar event display | F | F | U | U | U | F | U | [ToolJet](../packages/widget-definitions/src/widgets) · [rt86](09-sources.md#rt86) · [bu135](09-sources.md#bu135) |
| Components | Recurring series in calendar | M | F | U | U | U | U | U | [ToolJet](../packages/widget-definitions/src/widgets) · [rt86](09-sources.md#rt86) |
| Components | File picker or upload | F | F | F | F | F | F | F · legacy | [ToolJet](../packages/widget-definitions/src/widgets) · [rt58](09-sources.md#rt58) · [BS07](09-sources.md#bs07) · [as428](09-sources.md#as428) · [ui234](09-sources.md#ui234) · [bu126](09-sources.md#bu126) · [BW08](09-sources.md#bw08) |
| Components | Choose worksheet from uploaded workbook | P | L · recipe | U | U | U | U | U | [ToolJet](../packages/widget-definitions/src/widgets) · [RTxlsx](09-sources.md#rtxlsx) |
| Components | Rich text editing | F | F | F | U | F | U | F | [ToolJet](../packages/widget-definitions/src/widgets) · [rt245](09-sources.md#rt245) · [BW08](09-sources.md#bw08) · [as449](09-sources.md#as449) · [ui267](09-sources.md#ui267) |
| Components | Tree selection | F | F | F | U | F | U | U | [ToolJet](../packages/widget-definitions/src/widgets) · [rt214](09-sources.md#rt214) · [as460](09-sources.md#as460) · [ui293](09-sources.md#ui293) |
| Components | Leaf-only selection without decorating each node | P | U | L · single | U | U | U | U | [ToolJet](../packages/widget-definitions/src/widgets) · [as460](09-sources.md#as460) |
| Components | Map with markers | F | F | F | U | F | L · embed | L · map component | [ToolJet](../packages/widget-definitions/src/widgets) · [rt92](09-sources.md#rt92) · [as437](09-sources.md#as437) · [ui249](09-sources.md#ui249) · [bu121](09-sources.md#bu121) · [BW08](09-sources.md#bw08) |
| Components | Formatted address from selected place | F | U | U | U | U | U | U | [ToolJet](../packages/widget-definitions/src/widgets) · [MSaddress](09-sources.md#msaddress) |
| Components | Kanban board | F | L · recipe | U | U | U | U | U | [ToolJet](../packages/widget-definitions/src/widgets) · [rt1032](09-sources.md#rt1032) |
| Components | Browse cards with user dragging disabled | F | U | U | U | U | U | U | [ToolJet](../packages/widget-definitions/src/widgets) · [NKboard](09-sources.md#nkboard) |
| Components | JSON editor | F | F | U | U | F | U | U | [ToolJet](../packages/widget-definitions/src/widgets) · [rt243](09-sources.md#rt243) · [ui245](09-sources.md#ui245) |
| Components | End-user code editor | F | U | U | U | U | U | F | [ToolJet](../packages/widget-definitions/src/widgets) · [BW08](09-sources.md#bw08) |
| Components | Navigation and page menus | F | F | F | U | F | F | F · legacy | [ToolJet](../packages/widget-definitions/src/widgets) · [rt71](09-sources.md#rt71) · [as438](09-sources.md#as438) · [ui93](09-sources.md#ui93) · [bu103](09-sources.md#bu103) · [BW08](09-sources.md#bw08) |


## Builder

| Category | Feature | ToolJet | Retool | Appsmith | Superblocks | UI Bakery | Budibase | Windmill | Evidence references |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Builder | Inspect component hierarchy | F | F | L · entity list | U | U | U | U | [ToolJet](../frontend/AGENTS.md) · [rt10](09-sources.md#rt10) · [as69](09-sources.md#as69) · [ui72](09-sources.md#ui72) · [Aexplore](09-sources.md#aexplore) |
| Builder | Select or duplicate multiple components | F | F | F | U | U | F | U | [ToolJet](../frontend/AGENTS.md) · [rt256](09-sources.md#rt256) · [as14](09-sources.md#as14) · [bu18](09-sources.md#bu18) |
| Builder | Group resize or bulk property edit | P | U | U | U | U | U | U | [ToolJet](../frontend/AGENTS.md) |
| Builder | Copy components across applications | L | U | F | U | U | U | U | [ToolJet](../frontend/AGENTS.md) · [as51](09-sources.md#as51) |
| Builder | Builder keyboard shortcuts | F | F | F | U | F | F | U | [ToolJet](../frontend/AGENTS.md) · [rt256](09-sources.md#rt256) · [as14](09-sources.md#as14) · [ui55](09-sources.md#ui55) · [bu18](09-sources.md#bu18) |
| Builder | Responsive desktop/mobile layout | L | F | B · alpha | U | F | F | U | [ToolJet](../frontend/AGENTS.md) · [rt77](09-sources.md#rt77) · [as400](09-sources.md#as400) · [ui78](09-sources.md#ui78) · [bu99](09-sources.md#bu99) |
| Builder | Flex container layout | L | U | U | U | F | U | U | [ToolJet](../frontend/AGENTS.md) · [ui235](09-sources.md#ui235) |
| Builder | Automatic component height | W | U | U | U | F | U | U | [ToolJet](../frontend/AGENTS.md) · [ui43](09-sources.md#ui43) |
| Builder | Shared themes or design tokens | W | F | U | U | F | F | U | [ToolJet](../frontend/AGENTS.md) · [rt94](09-sources.md#rt94) · [ui79](09-sources.md#ui79) · [bu100](09-sources.md#bu100) |
| Builder | App-wide code search and jump to entity | F | F · Classic | U | U | U | U | E · workspace search | [ToolJet](../frontend/AGENTS.md) · [wm191](09-sources.md#wm191) · [B40](09-sources.md#b40) |
| Builder | Cross-entity find and replace | U | U | U | U | U | U | U | [ToolJet](../frontend/AGENTS.md) |
| Builder | Binding dependency inspection | F | F · Classic | L · diagnostic | U | U | U | U | [ToolJet](../frontend/AGENTS.md) · [as276](09-sources.md#as276) · [Rdep](09-sources.md#rdep) |
| Builder | Reference-aware refactoring | L | U | U | U | U | U | U | [ToolJet](../frontend/AGENTS.md) |
| Builder | Reusable UI modules across apps | E | F | F | U | F | U | U | [ToolJet](../frontend/AGENTS.md) · [rt78](09-sources.md#rt78) · [as308](09-sources.md#as308) · [ui64](09-sources.md#ui64) |
| Builder | Full-screen editor preview | W | F | U | U | F | U | F | [ToolJet](../frontend/AGENTS.md) · [rt31](09-sources.md#rt31) · [ui72](09-sources.md#ui72) · [wm75](09-sources.md#wm75) |
| Builder | Builder accessibility diagnostics | U | U | U | U | U | U | U | [ToolJet](../frontend/AGENTS.md) · [B31](09-sources.md#b31) |
| Builder | Builder load and rendering diagnostics | L | F | U | U | F | U | U | [ToolJet](../frontend/AGENTS.md) · [rt82](09-sources.md#rt82) · [ui387](09-sources.md#ui387) |
| Builder | Undo/redo during canvas authoring | F | F | F | U | U | U | U | [ToolJet](../frontend/AGENTS.md) · [rt256](09-sources.md#rt256) · [as14](09-sources.md#as14) |
| Builder | Refactor shared query or JavaScript modules | L | U | L · packages | U | L · libraries | U | U | [ToolJet](../frontend/AGENTS.md) · [as299](09-sources.md#as299) · [ui57](09-sources.md#ui57) |


## Data and queries

| Category | Feature | ToolJet | Retool | Appsmith | Superblocks | UI Bakery | Budibase | Windmill | Evidence references |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Data and queries | Connect databases and REST resources | F | F | F | F | F | F | F | [ToolJet](../server/src/modules/data-queries/service.ts) · [rt1103](09-sources.md#rt1103) · [as263](09-sources.md#as263) · [sb36](09-sources.md#sb36) · [ui48](09-sources.md#ui48) · [bu81](09-sources.md#bu81) · [wm32](09-sources.md#wm32) |
| Data and queries | Metadata and schema discovery | L | F | U | U | L · field-types | U | U | [ToolJet](../server/src/modules/data-queries/service.ts) · [rtgraphql](09-sources.md#rtgraphql) · [ui41](09-sources.md#ui41) |
| Data and queries | GraphQL schema-aware completion | M | F | U | U | U | U | U | [ToolJet](../server/src/modules/data-queries/service.ts) · [rtgraphql](09-sources.md#rtgraphql) |
| Data and queries | SQL authoring assistance | L | U | U | U | U | U | L · code editor | [ToolJet](../server/src/modules/data-queries/service.ts) · [wm7](09-sources.md#wm7) · [wm148](09-sources.md#wm148) |
| Data and queries | Inspectable query response | F | F | U | F | F | U | F | [ToolJet](../server/src/modules/data-queries/service.ts) · [rt1082](09-sources.md#rt1082) · [ui59](09-sources.md#ui59) · [wm75](09-sources.md#wm75) · [sb6](09-sources.md#sb6) |
| Data and queries | Execution history at builder session scope | L | F | U | F | F | U | U | [ToolJet](../server/src/modules/data-queries/service.ts) · [rt1082](09-sources.md#rt1082) · [ui59](09-sources.md#ui59) · [sb6](09-sources.md#sb6) |
| Data and queries | Explain elapsed time by execution phase | P | F | U | L · backend trace | U | U | U | [ToolJet](../server/src/modules/data-queries/service.ts) · [rt1124](09-sources.md#rt1124) · [sb6](09-sources.md#sb6) |
| Data and queries | Cache query results | W | F | U | U | U | U | F | [ToolJet](../server/src/modules/data-queries/service.ts) · [rt376](09-sources.md#rt376) · [wm35](09-sources.md#wm35) |
| Data and queries | Preview with synthetic response fixtures | M | B · app tests | U | U | L · recipe | U | L · step | [ToolJet](../server/src/modules/data-queries/service.ts) · [rt1122](09-sources.md#rt1122) · [ui9](09-sources.md#ui9) · [BW02](09-sources.md#bw02) · [BR06](09-sources.md#br06) |
| Data and queries | Cancel in-flight requests | L | U | U | U | U | U | L · jobs | [ToolJet](../server/src/modules/data-queries/service.ts) · [wm164](09-sources.md#wm164) |
| Data and queries | Read request coalescing across bindings | U | U | U | U | U | U | U | [ToolJet](../server/src/modules/data-queries/service.ts) · [wm76](09-sources.md#wm76) |
| Data and queries | Retry policy for transient failures | L | U | U | U | L · recipe | U | F | [ToolJet](../server/src/modules/data-queries/service.ts) · [ui106](09-sources.md#ui106) · [wm125](09-sources.md#wm125) |
| Data and queries | Optimistic updates with automatic reversal | U | U | U | U | U | U | U | [ToolJet](../server/src/modules/data-queries/service.ts) |
| Data and queries | Transaction spanning multiple app queries | U | U | U | U | U | U | U | [ToolJet](../server/src/modules/data-queries/service.ts) · [as77](09-sources.md#as77) |
| Data and queries | Test credentials and connection health | L | U | U | U | U | U | U | [ToolJet](../server/src/modules/data-queries/service.ts) · [sb52](09-sources.md#sb52) |
| Data and queries | Secrets management | E | U | U | F | U | E · paid | F | [ToolJet](../server/ee/audit-logs/controller.ts) · [sb84](09-sources.md#sb84) · [ui84](09-sources.md#ui84) · [bu84](09-sources.md#bu84) · [wm33](09-sources.md#wm33) |
| Data and queries | Fine-grained data source access | E | U | F | F | U | U | U | [ToolJet](../server/ee/audit-logs/controller.ts) · [as7](09-sources.md#as7) · [sb68](09-sources.md#sb68) |
| Data and queries | Built-in relational data store | F | F | U | F | F | F | F | [ToolJet](../server/src/modules/tooljet-db/AGENTS.md) · [rt572](09-sources.md#rt572) · [sb132](09-sources.md#sb132) · [ui161](09-sources.md#ui161) · [bu43](09-sources.md#bu43) · [wm180](09-sources.md#wm180) |
| Data and queries | CSV bulk import to existing table | F | U | L · recipe | U | L · recipe | F | U | [ToolJet](../server/src/modules/tooljet-db/AGENTS.md) · [as66](09-sources.md#as66) · [ui86](09-sources.md#ui86) · [buCSV](09-sources.md#bucsv) |
| Data and queries | Map different source headers on import | P | U | U | U | U | L · exact match | U | [ToolJet](../server/src/modules/tooljet-db/AGENTS.md) · [BP01](09-sources.md#bp01) · [buCSV](09-sources.md#bucsv) |
| Data and queries | Self-referencing foreign key from editor | P | U | U | U | U | U | U | [ToolJet](../server/src/modules/tooljet-db/AGENTS.md) · [Ntree](09-sources.md#ntree) |


## End-user experience

| Category | Feature | ToolJet | Retool | Appsmith | Superblocks | UI Bakery | Budibase | Windmill | Evidence references |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| End-user experience | Persistent user-specific display preferences | P | L · recipe | U | U | U | L · session | U | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [B08](09-sources.md#b08) · [bu131](09-sources.md#bu131) |
| End-user experience | Saved search or bookmark a personal filter | P | L · recipe | U | U | U | U | U | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [B08](09-sources.md#b08) |
| End-user experience | Favorite workspaces or apps | W | F | F | U | U | F | U | [ToolJet](../frontend/src/HomePage/HomePage.jsx) · [L39](09-sources.md#l39) · [L42](09-sources.md#l42) · [L24](09-sources.md#l24) |
| End-user experience | Recently opened applications | W | F | U | U | U | U | U | [ToolJet](../frontend/src/HomePage/HomePage.jsx) · [L39](09-sources.md#l39) |
| End-user experience | Notification center for app users | U | L · push-only | U | U | U | U | U | [ToolJet](../frontend/src/HomePage/HomePage.jsx) · [rt602](09-sources.md#rt602) |
| End-user experience | Approval inbox and assigned tasks | W | L · authored task app | L · template | U | U | U | L · Teams cards | [ToolJet](../server/ee/workflows) · [rt349](09-sources.md#rt349) · [as464](09-sources.md#as464) · [wm121](09-sources.md#wm121) |
| End-user experience | Application feedback or discussions | L | L · comment thread | U | U | U | L · builder | U | [ToolJet](../server/src/modules/versions) · [rt56](09-sources.md#rt56) · [bu22](09-sources.md#bu22) |
| End-user experience | Application-wide record search | U | U | U | U | U | U | U | [ToolJet](../frontend/src/HomePage/HomePage.jsx) · [wm69](09-sources.md#wm69) |
| End-user experience | Native mobile client and device APIs | W | F | U | U | U | U | U | [ToolJet](../frontend/AGENTS.md) · [rt603](09-sources.md#rt603) |
| End-user experience | Offline capture with synchronized writes | U | L · mobile | U | U | U | U | U | [ToolJet](../frontend/AGENTS.md) · [rt641](09-sources.md#rt641) · [NHS](09-sources.md#nhs) · [B33](09-sources.md#b33) |
| End-user experience | App-facing localization | L | F | U | U | L · recipe | E · paid | U | [ToolJet](../frontend/AGENTS.md) · [rt29](09-sources.md#rt29) · [ui99](09-sources.md#ui99) · [bu256](09-sources.md#bu256) |
| End-user experience | Custom end-user keyboard shortcuts | L | F | U | U | L · recipe | U | U | [ToolJet](../frontend/AGENTS.md) · [rt39](09-sources.md#rt39) · [ui105](09-sources.md#ui105) |
| End-user experience | Persist unfinished form across visits | U | U | U | U | U | L · recipe | U | [ToolJet](../frontend/src/AppBuilder/Widgets/Form/Form.jsx) · [bu13](09-sources.md#bu13) |


## Testing and reliability

| Category | Feature | ToolJet | Retool | Appsmith | Superblocks | UI Bakery | Budibase | Windmill | Evidence references |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Testing and reliability | Test authoring for customer-built apps | U | B · beta | U | U | U | U | U | [ToolJet](../frontend/src/test/app-builder/README.md) · [rt1122](09-sources.md#rt1122) · [wm51](09-sources.md#wm51) |
| Testing and reliability | Deterministic query assertions | U | B · beta | U | U | U | U | U | [ToolJet](../frontend/src/test/app-builder/README.md) · [rt1122](09-sources.md#rt1122) · [wm51](09-sources.md#wm51) |
| Testing and reliability | Role-based preview | W | U | U | U | U | L · automation tests | U | [ToolJet](../frontend/src/test/app-builder/README.md) · [L18](09-sources.md#l18) |
| Testing and reliability | Builder event logs and state inspection | F | F | U | U | F | F | U | [ToolJet](../frontend/src/AppBuilder/QueryPanel/RuntimeDebugger/RuntimeDebugger.jsx) · [rt9](09-sources.md#rt9) · [ui59](09-sources.md#ui59) · [bu160](09-sources.md#bu160) |
| Testing and reliability | Production app error reporting | L | F | U | U | U | U | L · jobs | [ToolJet](../frontend/src/AppBuilder/QueryPanel/RuntimeDebugger/RuntimeDebugger.jsx) · [rt80](09-sources.md#rt80) · [ui59](09-sources.md#ui59) · [wm99](09-sources.md#wm99) |
| Testing and reliability | Runtime performance monitoring | L | F | U | U | U | U | L · jobs | [ToolJet](../frontend/src/AppBuilder/QueryPanel/RuntimeDebugger/RuntimeDebugger.jsx) · [rt82](09-sources.md#rt82) · [wm99](09-sources.md#wm99) |
| Testing and reliability | Session replay for app diagnosis | U | L · integration | U | U | U | U | U | [ToolJet](../frontend/src/AppBuilder/QueryPanel/RuntimeDebugger/RuntimeDebugger.jsx) · [rt83](09-sources.md#rt83) |
| Testing and reliability | Release checks or approval gates | E | L · app-test publish gate | U | L · Git provider | U | U | E · rulesets | [ToolJet](../server/src/modules/versions) · [rt1121](09-sources.md#rt1121) · [sb24](09-sources.md#sb24) · [wm192](09-sources.md#wm192) · [sb25](09-sources.md#sb25) · [BR06](09-sources.md#br06) |
| Testing and reliability | Roll back to previous app release | F | F | F | F | F | U | F | [ToolJet](../server/src/modules/versions) · [rt30](09-sources.md#rt30) · [as32](09-sources.md#as32) · [ui74](09-sources.md#ui74) · [wm102](09-sources.md#wm102) · [sb24](09-sources.md#sb24) |
| Testing and reliability | AI-generated app tests | U | B · beta | U | U | U | U | U | [ToolJet](../frontend/src/test/app-builder/README.md) · [rt1122](09-sources.md#rt1122) |


## Collaboration and administration

| Category | Feature | ToolJet | Retool | Appsmith | Superblocks | UI Bakery | Budibase | Windmill | Evidence references |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Collaboration and administration | Builder review comments attached to changes | E | U | U | L · preview | U | L · project | U | [ToolJet](../server/src/modules/versions) · [BS01](09-sources.md#bs01) · [bu22](09-sources.md#bu22) |
| Collaboration and administration | Review requests and approval-based publishing | E | F | U | L · Git provider | U | U | F | [ToolJet](../server/src/modules/versions) · [rt1118](09-sources.md#rt1118) · [sb24](09-sources.md#sb24) · [wm192](09-sources.md#wm192) · [sb25](09-sources.md#sb25) |
| Collaboration and administration | Compare versions and visualize changes | E | U | L · git | L · checkpoint previews | U | U | F | [ToolJet](../server/src/modules/versions) · [as30](09-sources.md#as30) · [sb24](09-sources.md#sb24) · [wm102](09-sources.md#wm102) |
| Collaboration and administration | Branch conflict resolution | E | U | F | L · Git provider | F | U | U | [ToolJet](../server/src/modules/versions) · [as30](09-sources.md#as30) · [sb25](09-sources.md#sb25) · [ui82](09-sources.md#ui82) |
| Collaboration and administration | Application ownership and inventory | L | U | U | U | U | U | U | [ToolJet](../frontend/src/HomePage/HomePage.jsx) · [sb68](09-sources.md#sb68) |
| Collaboration and administration | App cloning or import and export | F | F | F | U | F | F | U | [ToolJet](../server/src/modules/versions) · [rt26](09-sources.md#rt26) · [as51](09-sources.md#as51) · [ui77](09-sources.md#ui77) · [bu23](09-sources.md#bu23) |
| Collaboration and administration | CI/CD with Git | E | F | F | F | F | U | F | [ToolJet](../server/src/modules/versions) · [rt1119](09-sources.md#rt1119) · [as20](09-sources.md#as20) · [sb25](09-sources.md#sb25) · [ui81](09-sources.md#ui81) · [wm150](09-sources.md#wm150) |
| Collaboration and administration | Promote between environments | E | L · resource environments | F | U | F | F | E · Cloud/EE | [ToolJet](../server/src/modules/versions) · [rt1120](09-sources.md#rt1120) · [as23](09-sources.md#as23) · [sb83](09-sources.md#sb83) · [ui73](09-sources.md#ui73) · [bu40](09-sources.md#bu40) · [wm95](09-sources.md#wm95) · [rt822](09-sources.md#rt822) |
| Collaboration and administration | Change notifications for reviewers | W | U | U | U | U | U | U | [ToolJet](../server/src/modules/versions) |
| Collaboration and administration | Per-app usage and workspace active users | W | F | L · recipe | U | L · external | U | U | [ToolJet](../frontend/src/HomePage/HomePage.jsx) · [rt831](09-sources.md#rt831) · [as67](09-sources.md#as67) · [ui148](09-sources.md#ui148) · [bu249](09-sources.md#bu249) |
| Collaboration and administration | End-user app health dashboard | U | U | U | U | U | U | U | [ToolJet](../frontend/src/HomePage/HomePage.jsx) · [rt82](09-sources.md#rt82) |
| Collaboration and administration | Resource and job consumption | L | F | U | L · app spend | U | F | F | [ToolJet](../server/ee/workflows) · [rt341](09-sources.md#rt341) · [sb98](09-sources.md#sb98) · [bu223](09-sources.md#bu223) · [wm82](09-sources.md#wm82) |
| Collaboration and administration | Identify unused apps | U | L · analytics | U | U | U | U | U | [ToolJet](../frontend/src/HomePage/HomePage.jsx) · [rt831](09-sources.md#rt831) |
| Collaboration and administration | Granular groups and access policies | E | F | F | F | F | F | F | [ToolJet](../server/ee/audit-logs/controller.ts) · [rt1137](09-sources.md#rt1137) · [as5](09-sources.md#as5) · [sb68](09-sources.md#sb68) · [ui71](09-sources.md#ui71) · [bu229](09-sources.md#bu229) · [wm28](09-sources.md#wm28) |
| Collaboration and administration | Platform audit logs | E | F | F | F | F | E · paid | F | [ToolJet](../server/ee/audit-logs/controller.ts) · [rt827](09-sources.md#rt827) · [as0](09-sources.md#as0) · [sb81](09-sources.md#sb81) · [ui75](09-sources.md#ui75) · [bu251](09-sources.md#bu251) · [wm183](09-sources.md#wm183) |
| Collaboration and administration | Download filtered platform audit results | P | U | L · self-host ETL | U | U | E · paid | U | [ToolJet](../server/ee/audit-logs/controller.ts) · [as49](09-sources.md#as49) · [bu251](09-sources.md#bu251) |
| Collaboration and administration | Per-record field-change history in native DB | M | U | U | U | U | L · recipe | U | [ToolJet](../server/src/modules/tooljet-db/AGENTS.md) · [bu6](09-sources.md#bu6) · [L30](09-sources.md#l30) |
| Collaboration and administration | External observability destinations | W | F | U | F | L · self-host analytics | U | F | [ToolJet](../frontend/src/AppBuilder/QueryPanel/RuntimeDebugger/RuntimeDebugger.jsx) · [rt80](09-sources.md#rt80) · [sb122](09-sources.md#sb122) · [ui148](09-sources.md#ui148) · [wm99](09-sources.md#wm99) |
| Collaboration and administration | Administrative API or MCP | E | U | U | F | F | F | F | [ToolJet](../cli) · [sb80](09-sources.md#sb80) · [ui152](09-sources.md#ui152) · [bu257](09-sources.md#bu257) · [wm152](09-sources.md#wm152) |


## AI and automation

| Category | Feature | ToolJet | Retool | Appsmith | Superblocks | UI Bakery | Budibase | Windmill | Evidence references |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AI and automation | Context-aware app generation | E | F | U | F | F | U | F | [ToolJet](../server/ee/ai/AGENTS.md) · [rt1082](09-sources.md#rt1082) · [sb4](09-sources.md#sb4) · [ui22](09-sources.md#ui22) · [wm37](09-sources.md#wm37) |
| AI and automation | Select a UI element for AI editing | L | F | U | F | U | U | U | [ToolJet](../server/ee/ai/AGENTS.md) · [sb4](09-sources.md#sb4) · [rt1082](09-sources.md#rt1082) |
| AI and automation | AI-assisted query authoring | L | F | U | F | U | L · JS | F | [ToolJet](../server/ee/ai/AGENTS.md) · [rt374](09-sources.md#rt374) · [sb38](09-sources.md#sb38) · [bu163](09-sources.md#bu163) · [wm148](09-sources.md#wm148) |
| AI and automation | AI-assisted diagnosis | L | F | U | F | U | U | F | [ToolJet](../server/ee/ai/AGENTS.md) · [rt1123](09-sources.md#rt1123) · [sb1](09-sources.md#sb1) · [wm37](09-sources.md#wm37) |
| AI and automation | Generated app documentation | U | U | U | U | U | U | U | [ToolJet](../server/ee/ai/AGENTS.md) · [wm161](09-sources.md#wm161) |
| AI and automation | Persistent context and instructions for the AI | L | F | U | F | U | U | U | [ToolJet](../server/ee/ai/AGENTS.md) · [rt1098](09-sources.md#rt1098) · [sb9](09-sources.md#sb9) |
| AI and automation | Editable React or full-code application | E | F | U | F | F | U | F | [ToolJet](../server/ee/ai/AGENTS.md) · [rt1101](09-sources.md#rt1101) · [sb19](09-sources.md#sb19) · [ui21](09-sources.md#ui21) · [wm4](09-sources.md#wm4) |
| AI and automation | Visual-to-code round trip without loss | U | L · conversion | U | U | U | U | U | [ToolJet](../server/ee/ai/AGENTS.md) · [rt1102](09-sources.md#rt1102) |
| AI and automation | AI change preview and checkpoints | E | F | U | F | U | U | U | [ToolJet](../server/ee/ai/AGENTS.md) · [rt1082](09-sources.md#rt1082) · [sb5](09-sources.md#sb5) |
| AI and automation | Selectively accept individual AI edits | U | U | U | U | U | U | U | [ToolJet](../server/ee/ai/AGENTS.md) |
| AI and automation | Reusable components generated with AI | U | U | U | U | U | U | U | [ToolJet](../server/ee/ai/AGENTS.md) |
| AI and automation | AI performance optimization with verification | U | U | U | U | U | U | U | [ToolJet](../server/ee/ai/AGENTS.md) |
| AI and automation | AI-assisted app security review | U | U | U | F | U | U | U | [ToolJet](../server/ee/ai/AGENTS.md) · [sb91](09-sources.md#sb91) |
| AI and automation | Runnable agents connected to tools | L | F | U | U | U | F | F | [ToolJet](../server/ee/ai/AGENTS.md) · [rt300](09-sources.md#rt300) · [bu32](09-sources.md#bu32) · [wm38](09-sources.md#wm38) |
| AI and automation | Publish an API or webhook | L | F | U | W · Clark workflows | L · server action | F | F | [ToolJet](../server/ee/workflows) · [rt347](09-sources.md#rt347) · [sb6](09-sources.md#sb6) · [ui58](09-sources.md#ui58) · [bu172](09-sources.md#bu172) · [wm134](09-sources.md#wm134) · [sb20](09-sources.md#sb20) |
| AI and automation | Scheduled and background jobs | E | F | F | W · Clark | U | F | F | [ToolJet](../server/ee/workflows) · [rt346](09-sources.md#rt346) · [as467](09-sources.md#as467) · [sb20](09-sources.md#sb20) · [bu171](09-sources.md#bu171) · [wm130](09-sources.md#wm130) |
| AI and automation | Workflow concurrency or worker limits | W | F | U | U | U | U | E · Cloud/EE limits | [ToolJet](../server/ee/workflows) · [rt310](09-sources.md#rt310) · [wm185](09-sources.md#wm185) |
| AI and automation | Long-running suspend and resume | E | F | F | U | U | U | F | [ToolJet](../server/ee/workflows) · [rt330](09-sources.md#rt330) · [as464](09-sources.md#as464) · [wm122](09-sources.md#wm122) · [WMapproval](09-sources.md#wmapproval) |
| AI and automation | Workflow history and step inspection | E | F | F | U | L · actions | F | F | [ToolJet](../server/ee/workflows) · [rt311](09-sources.md#rt311) · [as470](09-sources.md#as470) · [ui59](09-sources.md#ui59) · [bu201](09-sources.md#bu201) · [wm82](09-sources.md#wm82) |
| AI and automation | Retries and recovery for workflow steps | L | F | U | U | U | U | F | [ToolJet](../server/ee/workflows) · [rt332](09-sources.md#rt332) · [wm125](09-sources.md#wm125) |
| AI and automation | Event-triggered execution | E | F | F | W · Clark | U | F | F | [ToolJet](../server/ee/workflows) · [rt342](09-sources.md#rt342) · [as473](09-sources.md#as473) · [sb20](09-sources.md#sb20) · [bu169](09-sources.md#bu169) · [wm5](09-sources.md#wm5) |
| AI and automation | Shared query or function libraries | W | F | L · packages | U | F | U | F | [ToolJet](../server/src/modules/data-queries/service.ts) · [rt333](09-sources.md#rt333) · [as300](09-sources.md#as300) · [ui57](09-sources.md#ui57) · [wm91](09-sources.md#wm91) |
| AI and automation | CLI and app-development MCP | L | F | U | F | F | U | F | [ToolJet](../cli) · [rt1106](09-sources.md#rt1106) · [sb8](09-sources.md#sb8) · [ui27](09-sources.md#ui27) · [wm133](09-sources.md#wm133) |


## Operator and builder actions

| Category | Feature | ToolJet | Retool | Appsmith | Superblocks | UI Bakery | Budibase | Windmill | Evidence references |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Operator and builder actions | Scroll a loaded row into view by key | P | F | U | U | U | U | U | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [rt145](09-sources.md#rt145) |
| Operator and builder actions | Export all matching rows across server pages | P | U · requested | U | U | U | U | U | [ToolJet](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js) · [MSexport](09-sources.md#msexport) · [L41](09-sources.md#l41) |
| Operator and builder actions | Inspect a structured mutation without executing | P | F | U | U | U | U | U | [ToolJet](../server/src/modules/data-queries/service.ts) · [BR09](09-sources.md#br09) |
| Operator and builder actions | Named synthetic workflow input scenarios | P | U | U | U | U | U | F | [ToolJet](../server/ee/workflows) · [BW01](09-sources.md#bw01) · [BW06](09-sources.md#bw06) |
| Operator and builder actions | Calendar date and view action | P | L · settings | U | U | U | U | U | [ToolJet](../packages/widget-definitions/src/widgets) · [rt86](09-sources.md#rt86) |


## Administration

| Category | Feature | ToolJet | Retool | Appsmith | Superblocks | UI Bakery | Budibase | Windmill | Evidence references |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Administration | Compliance reporting or evidence delivery | L | U | L · audit export | L · attestations | U | L · audit export | U | [ToolJet](../server/ee/audit-logs/controller.ts) · [sb125](09-sources.md#sb125) · [as49](09-sources.md#as49) · [L13](09-sources.md#l13) |


## Automation

| Category | Feature | ToolJet | Retool | Appsmith | Superblocks | UI Bakery | Budibase | Windmill | Evidence references |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Automation | Parallel execution of workflow branches | U | U | U | U | U | U | F | [ToolJet](../server/ee/workflows) · [WMparallel](09-sources.md#wmparallel) |


## Enterprise

| Category | Feature | ToolJet | Retool | Appsmith | Superblocks | UI Bakery | Budibase | Windmill | Evidence references |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Enterprise | Row-level access policies on stored data | L | U | U | L · identity | L · recipe | U | U | [ToolJet](../server/ee/audit-logs/controller.ts) · [ui100](09-sources.md#ui100) · [sb7](09-sources.md#sb7) |


## Platform profiles and customer signals

The primary-competitor columns are intentionally comparable by task. These profiles add product direction, usage context and the secondary platforms that change a decision. The dates and evidence limitations for each ID are in the [source registry](09-sources.md).

### Retool

The October 2026 general availability of its AI React builder and November app-testing release make app reliability part of the comparison. Retool also maintains a Classic surface with mature grid grouping, row drilldowns, navigation, application monitoring and version history. In a vendor-selected case, Oddbox support agents categorize, log and update customer complaints. Distinct builders describe writing scripts to persist individual filter choices and requesting selected-row downloads. A grouping user reports friction exporting summarized data. These are examples of actual operational jobs, with no evidence that any particular grid option drove retention. Staff confirmed keyboard entry for an older Table; the newer variant still generated a usability request. The change of builders makes cross-generation comparisons particularly risky. [B01, B02, B07–B10, B13–B15, B21–B24, B27, B39]

### Appsmith

The classic Table supports inline editing, bulk-save events and server pagination, which are visible in its published source. Its separate responsive Table alpha advertises saved views, virtual rows, column grouping, numeric group aggregates and selected-row CSV. This is recent directional evidence, with alpha scope limiting production conclusions. Two independent users, in 2023 and 2026, ask for Tab-driven grid editing. A November 2025 release improved focus between inputs but left a distinguishable workflow unresolved. An energy technology customer cited Postgres/API integration, search and analytics and reported choosing Appsmith after evaluating Retool. G2 reviews add complaints around load performance and learning curve without quantifying either among ToolJet customers. The self-hosted usage dashboard in the docs is a MongoDB-backed recipe. [B04, B05, B11, B12, B20, B25, B26, B28, B29, B42]

### Superblocks

The classic visual builder includes a Table, Grid, file picker and custom React components. A practitioner who built a projects app used sorting, search, resizing, column reordering and export. The same author identified saved filters, server-side pagination, conditional formatting and inline editing without exercising them. The platform documents commit-specific previews for collecting interface feedback. Its enterprise offering exports traces, metrics and audit records to customer tools. These capabilities apply to different product generations and plans. [BS01, BS02, BS04, BS06, BS07]

Clark’s governed context is a meaningful differentiator. Admins review proposed knowledge edits, and teams can promote knowledge from one app to wider scopes. Flex describes central controls over resources, prompts and access as part of making AI-built internal tools usable company-wide. In contrast, one Cvent engineer reports a need for structured unit tests, clearer connector diagnostics and faster complex dashboards, and describes custom HTML/CSS workarounds. Neither source establishes the frequency of these issues across the customer base. A publish-time security scan or an IDE preview is insufficient evidence of automated tests of a customer’s business logic. [BS03, BS05, BS08]

The current Clark guide describes scheduled and event-triggered workflows as coming soon. The classic product and new Clark editor should be evaluated separately in a sales comparison. [sb20](09-sources.md#sb20) · [BS06](09-sources.md#bs06)

### UI Bakery

UI Bakery connects a visual web-app builder to page-scoped and global actions, typed table columns, reusable versioned modules and Git-based releases. Builders can inspect a query's response size and split a request into upload, source roundtrip and download time. Teams can protect branches, resolve conflicts through their Git provider and restore a release. The June 2026 release improved automation history failure handling and release flows, and the October release improved agent responsiveness during checks. [Action diagnostics](https://docs.uibakery.io/concepts/actions/logs-and-debugging) · [Modules](https://docs.uibakery.io/concepts/modules) · [Git](https://docs.uibakery.io/concepts/source-control) · [June 2026 release](https://changelog.uibakery.io/en/june-2026-cloud-31870-and-31870_rc0-iIbmKegE) · [October 2026 release](https://changelog.uibakery.io/en/october-2026-cloud-32030-and-32030_rc0)

Qualifirst reports daily operational use after replacing spreadsheet workflows. One forum author described manually scrolling hundreds of records to resume work, and another traced a delay that occurred only when a component triggered an action. A Capterra reviewer compared alternatives on backend support and builder complexity and wanted better onboarding examples. These observations support table navigation and diagnostics research. They do not measure adoption of individual features. [Qualifirst](https://uibakery.io/clients/how-qualifirst-cut-300-000-in-annual-development-costs-and-took-control-of-their-internal-tooling) · [Viewport request](https://community.uibakery.io/t/improve-table-component-pagination-viewport-control/974) · [Trigger performance](https://community.uibakery.io/t/component-trigger-performance/1090) · [Capterra reviews](https://www.capterra.com/p/203008/UI-Bakery/reviews/)

The indexed description of the Action Behavior Centers demo also identifies clinical case review and reporting. The video itself was inaccessible in this session, so the demo contributes workflow context only. [UIdemo](09-sources.md#uidemo)

### Budibase

Budibase combines views with server-enforced filters, calculations and grouping, editable tables, and role-scoped row actions wired to automations. Its test runner accepts trigger inputs and a role. Budibase 4.0 added persistent agent requests with defined operations and escalation. Its service portal brings apps and requests together. In the open-source checkout at `b75dcf21`, the admin interface wires filtered audit downloads and the API tests verify that users can favorite an app independently. Workspace/data-layer views do not establish private end-user table presets. [Views](https://docs.budibase.com/docs/views) · [Row actions](https://docs.budibase.com/docs/row-actions) · [Role testing](https://docs.budibase.com/docs/activating-and-testing) · [November 2026 release](https://budibase.com/blog/budibase-4-0/) · [Portal](https://budibase.com/product/service-portal/) · [Audit download source](https://github.com/Budibase/budibase/blob/b75dcf2100b5fb7ba7687327f0cdaaeda5f59a1b/packages/builder/src/settings/pages/auditLogs/index.svelte#L286) · [Favorites tests](https://github.com/Budibase/budibase/blob/b75dcf2100b5fb7ba7687327f0cdaaeda5f59a1b/packages/server/src/api/routes/tests/workspaceFavourites.spec.ts#L122)

Minitab describes daily shared campaign tracking across previously siloed tools. A GitHub participant requested export of all filtered rows and selected columns. A G2 reviewer reported mobile limitations while praising ready-made templates and integrations. Budibase's audit-table recipe requires custom logic to compare old and new field values. The recipe demonstrates implementation effort. The Minitab story supports the operational context and does not attribute retention to any particular feature. [Minitab](https://budibase.com/customers/minitab/) · [Export request](https://github.com/Budibase/budibase/discussions/11397) · [G2 reviews](https://www.g2.com/products/budibase/reviews) · [Audit-table recipe](https://docs.budibase.com/docs/create-an-audit-table)

### Windmill

Windmill’s current full-code path uses React or Svelte. Its legacy low-code editor includes charts, text and code inputs, and an editable AgGrid with filters, pagination and a server-backed infinite-table variant. Richer enterprise grid capabilities require the applicable component and license. Its flow editor runs an individual step, loop iteration or flow, can restore historical and named saved inputs, and can replace a step with a manual or previous successful result. Source inspection confirmed separate saved and historical pickers. The November 2026 SDK release extends mocks to subflows, evidence of sustained engineering investment. The platform also supports input-keyed TTL caching, retry schedules, error handlers and per-step execution diagnostics. [BW01–BW03, BW06–BW12]

Qovery describes moving billing orchestration into Windmill, with observability among its selection criteria. Investing.com cites logging, tracing, portable code and fast self-host setup. Separate public reporters describe losing step context between editor sessions and being unable to rehydrate object inputs from history. These are specific examples of how builders use testing and diagnostic surfaces. They do not show how many customers need a named fixture library in ToolJet. [BW04, BW05, BW13, BW14]

### DronaHQ

DronaHQ’s grid groups records into collapsible sections and supports filtering and export. A mobile action marked for offline use can queue a server operation locally until the device reconnects and the app relaunches. The product also advertises a preview query timeline and watchlist. Its self-hosted changelog documents ongoing connector work. Endy describes using consolidated customer and order data for support, while selected G2 reviewers identify the learning curve for advanced use. The Endy case substantiates operational lookup demand. We found no evidence linking that customer’s adoption to offline writes, grouping or timeline debugging. [BD01–BD06]

### Jet Admin

Jet Admin emphasizes operations on existing external records, relationships and computed fields, and demonstrates multi-step approvals with row- and column-level permissions. Its troubleshooting guide documents manual recovery when a source schema change interrupts synchronization. A November 2026 G2 reviewer used natural-language generation to build a multi-select for expense entry but needed support to diagnose a workflow fault behind several entry buttons. A separate 2022 reviewer cited limits when implementing custom design systems. The first account supports selective AI and diagnosability research; neither establishes feature frequency. No comparable public series of dated product releases or customer-request counts was verified. [Data editor](https://docs.jetadmin.io/user-guide/data) · [Approval walkthrough](https://www.jetadmin.io/use-cases/approval-workflow) · [Resource sync](https://docs.jetadmin.io/faq-and-troubleshooting/a-data-resource-is-failing-to-sync) · [G2 reviews](https://www.g2.com/products/jet-admin/reviews)

### Lowcoder

Its January 2026 release invests in mobile navigation, Table controls and enterprise identity. Mobile navigation indicates work on responsive experiences. It does not establish offline sync. The Table docs describe structured data, editing and detail views. A February 2026 GitHub request identified the inability to control expanded rows programmatically, with two rocket reactions and no comments at access. This is direct demand for row control from one reporter. It should not be represented as Lowcoder support. The registry and release show breadth of components, with no reliable public signal that a specific component drove a customer purchase or renewal. [B17–B19]

### NocoBase

NocoBase's Professional Edition+ Record History plugin records create, update and delete changes for business records. Two distinct customers asked how to inspect before/after changes or obtain the capability at a lower tier. One discussed a custom workflow with support. A separate builder requested that a table remember their status filter after refresh. The November 2026 release stream includes redaction of secret values from audit writes, a design constraint for any equivalent capability. Plugin availability does not establish demand for every type of compliance export. Product-wide retention and cohort usage remain unverified. [Record History](https://v2.docs.nocobase.com/record-history) · [December 2025 request](https://forum.nocobase.com/t/record-keeping-and-system-monitoring/9523) · [Edition and workaround discussion](https://forum.nocobase.com/t/request-for-audit-logs-feature-in-community-edition-or-paid-plugin/5455) · [Filter persistence request](https://forum.nocobase.com/t/how-to-persist-save-filter-conditions-in-table-block-after-page-refresh/10637) · [November release timeline](https://nocode.nocobase.com/en/blog/timeline)

### Forest Admin

Forest Admin’s record UI supports AND/OR filtering and saved segments. Its operational inbox dispatches eligible records among operators, a different job from approving a paused workflow. The November 2026 changelog extends governed operations across tools and refines record activity filtering. Elevo’s engineering director describes combining teams, views and filters in customer operations. A Forest user asks for a default filter operators can clear on an orders segment, while another asks to export a filtered record selection. These are separate reporters and jobs. They justify studying reusable operator views and scoped export, while personal column preferences, cross-device persistence and measured retention would require other evidence. [BF01–BF06]

### Microsoft Power Apps

Model-driven apps offer private, default and shareable views over Dataverse. The view includes sort, column preferences and filters, with permissions governing sharing. This is the clearest supplied reference for a recurring operator task. Canvas apps separately have a maker accessibility checker and Test Studio. Model-driven and canvas capabilities cannot be transferred across the two automatically. Microsoft’s August 2026 guide demonstrates ongoing documentation investment. The stronger evidence of demand for private views comes from independent builder reports elsewhere. No reliable feature-specific Microsoft adoption, churn or attributed complaint was identified in this sample. [B06–B08, B31, B32]

Microsoft’s NHS Property Services case documents frontline audits that rely on offline capture. That is stronger evidence of a field-specific job than general mobile availability. ToolJet’s native mobile work and the scope of its offline write guarantees need owner confirmation before any separate investment. [NHS](09-sources.md#nhs) · [B33](09-sources.md#b33)

## Comparison coverage

The table below counts cells with documentation of the exact or an adjacent scoped behavior. The remaining cells were unresolved in this review. This is evidence coverage, not a product score. A source cited beside U can document the boundary that prevented a stronger classification.

| Primary platform | Scoped evidence, including adjacent or WIP | Unresolved |
| --- | --- | --- |
| Retool | 103 | 51 |
| Appsmith | 56 | 98 |
| Superblocks | 38 | 116 |
| UI Bakery | 56 | 98 |
| Budibase | 50 | 104 |
| Windmill | 61 | 93 |
