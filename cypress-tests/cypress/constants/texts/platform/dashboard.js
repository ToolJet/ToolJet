export const dashboardText = {
  emptyPageHeader: "You don't have any apps yet",
  emptyPageDescription:
    "You can start building from a blank canvas, use a pre-built template, or generate an app using AI. Choose the option that best fits your workflow.",
  createAppButton: "Create an app",
  chooseFromTemplate: "Choose from template",
  darkMode: "#808080",
  lightMode: "#fff",
  dropdownText: "My workspace",
  editButton: "Edit",
  manageUsers: "Manage Users",
  manageGroups: "Manage Groups",
  manageSSO: "Manage SSO",
  profileLink: "Profile",
  logoutLink: "Logout",
  changeIconTitle: "Change Icon",
  changeButton: "Change",
  iconUpdatedToast: "Icon updated.",
  iconText: {
    appsIcon: "apps",
    archiveIcon: "archive",
    floppyIcon: "floppy",
    layerIcon: "layer",
    folderUpload: "folder-upload",
    gridIcon: "grid",
    homeIcon: "home",
    sentFastIcon: "sent-fast",
    serverIcon: "server",
    globeIcon: "globe",
    shareIcon: "share",
    shieldIcon: "shield",
    sunIcon: "sun",
    tableIcon: "table",
    menuHomeIcon: "menu-home",
    dragHandleIcon: "drag-handle",
  },
  seeAllAppsTemplateButton: "See all templates",
  updateFolderTitle: "Update folder",
  appClonedToast: "App cloned successfully!",
  darkModeText: "Dark Mode",
  lightModeText: "Light Mode",
  dashboardAppsHeaderLabel: "All apps",

  moveAppText: (appName) => {
    return `Update ${appName}'s folderto`;
  },
  addToFolderButton: "Add to folder",
  folderName: (folderName) => {
    return folderName;
  },
  homePageDividerText: "OR START WITH",
  homePagePromptHeader: "What do you want to build today?",
  appCardTitle: "Create a blank app",
  appCardDescription:
    "Build custom apps that make internal processes efficient",
  datasourceCardTitle: "Connect to a data source",
  datasourceCardDescription:
    "Link your tools to existing databases, spreadsheets, APIs, and more",
  workflowCardTitle: "Create a workflow",
  workflowCardDescription:
    "Automate repetitive tasks to streamline business process",
  exploreTemplateCardTitle: "Explore templates",
  exploreTemplateCardDescription:
    "Get started quickly with ready-to-deploy applications",
  bulkMoveSuccessToast: (folderName) =>
    `Apps moved to "${folderName}" folder successfully!`,

  // AI-interface home page (new design)
  editorConnectDividerText: "OR USE TOOLJET WITH YOUR CODING AGENT",
  editorConnectCards: [
    {
      id: "claude-code",
      label: "Claude Code",
      description: "Install the plugin to build ToolJet apps from Claude Code",
    },
    {
      id: "codex",
      label: "Codex",
      description: "Install the plugin to build ToolJet apps from Codex",
    },
    {
      id: "grok",
      label: "Grok Build",
      description: "Install the plugin to build ToolJet apps from Grok Build",
    },
    {
      id: "others",
      label: "Others",
      description: "Connect any coding agent via MCP",
    },
  ],
  buildFromEditorModalTitle: "Build ToolJet apps from your coding agent",
  buildFromEditorModalDescription:
    "ToolJet ships an MCP server and a skill, so your coding agent can build and edit ToolJet apps straight from your editor.",
  byoaCreateTokenLinkText: "Workspace settings",
  byoaDocsLinkText: "Read setup guide",
  byoaNotNowButtonText: "Not now",
};

// Modules list empty state (redesigned dashboard).
export const moduleText = {
  emptyStateTitle: "Create your first module",
  emptyStateDescription: "Reuse UI and logic across your apps.",
  emptyStateHint: "Create a module from scratch or with AI.",
  addNewModule: "Add new module",
};
