export const cyParamName = (paramName = "") => {
  return String(paramName).toLowerCase().replace(/\s+/g, "-");
};

// Mirrors the frontend generateCypressDataCy: the hooks on dashboard rows, pins and menus are built from item names with it.
export const dashboardCyName = (name = "") =>
  String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

export const commonSelectors = {
  deleteWorkFlowOption: "[data-cy=delete-workflow-card-option]",
  globalWorkFlowsIcon: '[data-cy="icon-workflows"]',
  createWorkFlowsButton: '[data-cy="+-create-workflow"]',
  workFlowNameInputField: '[data-cy="app-name-input"]',
  toastMessage: ".go4109123758",
  oldToastMessage: ".go318386747",
  // Component delete confirmation (AppBuilder/Shared/EntityDelete/EntityDeleteDialog.tsx)
  entityDeleteModal: '[data-cy="entity-delete-modal"]',
  entityDeleteConfirm: '[data-cy="entity-delete-confirm"]',
  appSlugAccept: '[data-cy="app-slug-accepted-label"]',
  newToastMessage:
    '.drawer-container > [style="position: fixed; z-index: 9999; inset: 16px; pointer-events: none;"] > .go4109123758 > .go2072408551 > .go3958317564',
  toastCloseButton: '[data-cy="toast-close-button"]',
  editButton: "[data-cy=edit-button]",
  workspaceConstantNameInput: '[data-cy="name-input-field"]',
  workspaceConstantValueInput: '[data-cy="value-input-field"]',
  fileSelector: "[data-cy=uploaded-file-data]",
  searchField: "[data-cy='widget-search-box-search-bar']",
  workspaceCount: '[data-cy="workspace-count"]',
  firstWidget: "[data-cy=widget-list]:eq(0)",
  canvas: "[data-cy=real-canvas]",
  appCardOptionsButton: "[data-cy=app-card-menu-icon]",
  autoSave: "[data-cy=autosave-indicator]",
  inputFieldName: "[data-cy=name-input-field]",
  valueInputFieldd: "[data-cy=value-input-field]",
  skipButton: ".driver-close-btn",
  skipInstallationModal: "[data-cy=skip-button]",
  homePageLogo: "[data-cy=home-page-logo]",
  homePagePromptHeader: '[data-cy="home-page-prompt-header"]',
  pageLogo: 'svg[viewBox="0 0 375 63"], [data-cy=page-logo]',
  workEmailLabel: '[data-cy="work-email-label"]',
  workEmailInputField: "[data-cy=work-email-input]",
  emailInputError: '[data-cy="email-error-message"]',
  passwordLabel: '[data-cy="password-input-label"]',
  forgotPasswordLink: '[data-cy="forgot-password-link"]',
  passwordInputField: '[data-cy="password-input-input"]',
  signInButton: "[data-cy=login-button]",
  loginButton: '[data-cy="login-button"]',
  dropdown: "[data-cy=workspace-dropdown]",
  backButton: "[data-cy=left-sidebar-back-button]",
  // "Add new app": in the page header once the list has items, in the empty state before that
  appCreateButton: '[data-cy="add-new-blank-app"]',
  createButton: "[data-cy=create-button]",
  appNameInput: "[data-cy=app-name-input]",
  launchButton: "[data-cy=launch-button]",
  folderNameInput: "[data-cy=folder-name-input]",
  deleteAppOption: "[data-cy=delete-app-card-option]",
  cancelButton: "[data-cy=cancel-button]",
  modalComponent: "[data-cy=modal-component]",
  modalMessage: "[data-cy=modal-message]",
  createNewFolderButton: '[data-cy="add-new-folder"]',
  folderNameInput: "[data-cy=folder-name-input]",
  createFolderButton: "[data-cy=create-folder-button]",
  folderList: ".react-select__menu-list",
  empytyFolderImage: "[data-cy=empty-folder-image]",
  emptyFolderText: "[data-cy=empty-folder-text]",
  allApplicationsLink: "[data-cy=all-applications-link]",
  folderInfo: "[data-cy=folder-info]",
  folderInfoText: "[data-cy=folder-info-text]",
  folderCard: "[data-cy=folder-card]",
  folderPageTitle: "[data-cy=folder-page-title]",
  appCreationDetails: "[data-cy=app-creation-details]",
  homePageSearchBar: "[data-cy=home-page-search-bar]",
  editorPageLogo: '[data-cy="editor-page-logo"]',
  viewerPageLogo: '[data-cy="viewer-page-logo"]',
  lastPageArrow: '[data-cy="last-page-link"]',
  nextPageArrow: '[data-cy="next-page-link"]',
  inputUserSearch: '[data-cy="input-field-user-filter-search"]',
  filterButton: '[data-cy="filter-button"]',
  copyIcon: '[data-cy="copy-icon"]',
  addWorkspaceButton: '[data-cy="add-new-workspace-button"]',
  createWorkspaceButton: '[data-cy="create-workspace-button"]',
  workspaceLoginUrl: "[data-cy=workspace-login-url]",
  workspaceName: '[data-cy="workspace-name"]:eq(0)',
  signInHeader: '[data-cy="sign-in-header"]',
  signInSubHeader: '[data-cy="signup-info"]',
  createAnAccountLink: '[data-cy="create-an-account-link"]',
  signUpSectionHeader: '[data-cy="sign-up-header"]',
  signInRedirectText: '[data-cy="signin-redirect-text"]',
  signInRedirectLink: '[data-cy="signin-link"]',
  signUpTermsHelperText: '[data-cy="signup-terms-helper"]',
  termsOfServiceLink: '[data-cy="terms-of-service-link"]',
  privacyPolicyLink: '[data-cy="privacy-policy-link"]',
  redirectURL: '[data-cy="redirect-url"]',
  invitePageHeader: '[data-cy="join-my-workspace-header"]',
  invitePageSubHeader: '[data-cy="onboarding-page-description"]',
  userNameInputLabel: '[data-cy="name-input-label"]',
  invitedUserName: '[data-cy="name-input-input-value"]',
  invitedUserEmail: '[data-cy="email-input-value"]',
  invitedUseremail: '[data-cy="email-input-input-value"]',
  acceptInviteButton: '[data-cy="accept-invite-button"]',
  homePageIcon: '[data-cy="icon-home"]',
  databaseIcon: '[data-cy="icon-database"]',
  profileSettings: '[data-cy="profile-settings"]',
  // Profile settings and Logout sit in the sidebar's profile (avatar) menu
  profileMenuTrigger: '[data-cy="profile-menu-trigger"]',
  workspaceSettings: '[data-cy="workspace-settings"]',
  manageUsersOption: '[data-cy="users-list-item"]',
  manageGroupsOption: '[data-cy="groups-list-item"]',
  manageSSOOption: '[data-cy="workspace-login-list-item"]',
  themesOption: '[data-cy="themes-list-item"]',
  workspaceVariableOption: '[data-cy="workspace-variables-list-item"]',
  clearFilterButton: '[data-cy="clear-filter-button"]',
  userStatusSelect: '[data-cy="user-status-select-continer"]',
  emailInputLabel: '[data-cy="email-input-label"]',
  onboardingSeperator: '[data-cy="onboarding-separator"]',
  onboardingSeperatorText: '[data-cy="onboarding-separator-text"]',
  pageTitle: '[data-cy="page-title"]',
  enableToggleLabel: '[data-cy="enable-toggle-label"]',
  enableToggle: '[data-cy="enable-toggle"]',
  mainWrapper: '[data-cy="main-wrapper"]',
  editRectangleIcon: '[data-cy="edit-rectangle-icon"]',
  dashboardIcon: '[data-cy="icon-dashboard"]',
  notificationsIcon: '[data-cy="notifications-icon"]',
  notificationsCard: '[data-cy="notifications-card"]',
  notificationsCardTitle: '[data-cy="notifications-card-title"]',
  emptyNotificationIcon: '[data-cy="empty-notification-icon"]',
  emptyNotificationTitle: '[data-cy="empty-notification-title"]',
  emptyNotificationSubtitle: '[data-cy="empty-notification-subtitle"]',
  loadMoreNotifications: '[data-cy="load-more-notifications"]',
  allApplicationLink: '[data-cy="all-applications-link"]',
  logoutLink: "[data-cy=logout-link]",
  exportAllButton: '[data-cy="export-all-button"]',
  avatarImage: '[data-cy="avatar-image"]',
  selfHostSetUpBanner: '[data-cy="setup-banner-inner"]',
  HostBanner: '[data-cy="onboarding-image"]',
  adminSetup: '[data-cy="set-up-your-admin-account-header"]',
  signupTerms: '[data-cy="signup-terms-helper"]',
  selfHostSetUpSubBanner: '[data-cy="setup-sub-banner"]',
  selfHostSetUpCard: '[data-cy="setup-card"]',
  selfHostSetUpCardImage: '[data-cy="setup-card-image"]',
  selfHostSetUpCardHeader: '[data-cy="setup-card-header"]',
  selfHostSetUpCardSubHeader: '[data-cy="setup-card-sub-header"]',
  setUpToolJetButton: '[data-cy="setup-tooljet-button"]',
  setUpadminCheckPoint: '[data-cy="set-up-admin-check-point"]',
  setUpworkspaceCheckPoint: '[data-cy="set-up-your-workspace!-header"]',
  companyProfileCheckPoint: '[data-cy="company-profile-check-point"]',
  onboardingPageHeader: '[data-cy="onboarding-page-header"]',
  onboardingPageSubHeader: '[data-cy="onboarding-page-sub-header"]',
  onboardingPageDescription: '[data-cy="onboarding-page-description"]',
  passwordHelperText: '[data-cy="new-password-input-hint"]',
  continueButton: '[data-cy="continue-button"]',
  passwordHelperTextSignup: '[data-cy="password-input-hint"]',
  signUpButton: '[data-cy="sign-up-button"]',
  OnbordingContinue: '[data-cy="onboarding-submit-button"]',
  userAccountNameAvatar: '[data-cy="user-account-name-avatar"]',
  workspaceNameInputLabel: '[data-cy="onboarding-workspace-name-label"]',
  workspaceNameInputField: '[data-cy="onboarding-workspace-name-input"]',
  workspaceNameinput: '[data-cy="workspace-name-input-field"]',
  backArrow: '[data-cy="back-arrow"]',
  backArrowText: '[data-cy="back-arrow-text"]',
  onboardingPorgressBubble: '[data-cy="onboarding-progress-bubbles"]',
  skipArrow: '[data-cy="skip-button"]',
  skipArrowText: '[data-cy="skip-arrow-text"]',
  companyNameInputField: '[data-cy="company-name-input-field"]',
  nameInputField: '[data-cy="name-input-input"]',
  emailInputField: '[data-cy="email-input-input"]',
  skipbutton: '[class="driver-close-btn"]',
  backLogo: '[data-cy="editor-page-logo"]',
  backtoapps: '[data-cy="back-to-app-option"]',
  emailImage: '[data-cy="email-image"]',
  spamMessage: '[data-cy="info-message"]',
  resendEmailButton: '[data-cy="resend-verification-email-button"]',
  editEmailButton: '[data-cy="edit-email-button"]',
  createAccountCheckMark: '[data-cy="create-account-check-mark"]',
  createAccountCheckPoint: '[data-cy="create-account-check-point"]',
  verifyEmailCheckMark: '[data-cy="verify-email-check-mark"]',
  verifyEmailCheckPoint: '[data-cy="verify-email-check-point"]',
  backtoSignUpButton: '[data-cy="back-to-signup-button"]',
  forgotPasswordPageHeader: '[data-cy="forgot-password-header"]',
  forgotPasswordPageSubHeader: '[data-cy="signup-redirect-text"]',
  resetPasswordLinkButton: '[data-cy="send-a-reset-link-button"]',
  enterIcon: '[data-cy="enter-icon"]',
  passwordResetPageHeader: '[data-cy="reset-password-header"]',
  newPasswordInputLabel: '[data-cy="new-password-input-label"]',
  newPasswordInputField: '[data-cy="new-password-input-input"]',
  confirmPasswordInputFieldLabel: '[data-cy="confirm-password-input-label"]',
  confirmPasswordInputField: '[data-cy="confirm-password-input-input"]',
  resetPasswordButton: '[data-cy="reset-password-button"]',
  resetPasswordPageDescription: '[data-cy="reset-password-page-description"]',
  backToLoginButton: '[data-cy="back-to-login"]',
  // breadcrumbTitle: '[data-cy="app-header-label"]>>',
  breadcrumbHeaderTitle: (headerTitle) => {
    return `[data-cy="breadcrumb-header-${cyParamName(headerTitle)}"]>>`
  },
  breadcrumbTitle: '[data-cy="breadcrumb-header-workspace-settings"]>>',
  // breadcrumbPageTitle: '[data-cy="app-header-label"]',
  breadcrumbPageTitle: '[data-cy="breadcrumb-page-title"]',
  labelFullNameInput: '[data-cy="name-label"]',
  duplicateOption: '[data-cy="duplicate-group-card-option"]',
  confirmDuplicateButton: '[data-cy="confirm-button"]',
  inputFieldFullName: '[data-cy="name-input"]',
  labelEmailInput: '[data-cy="email-address-label"]',
  inputFieldEmailAddress: '[data-cy="email-address-input"]',
  closeButton: '[data-cy="close-button"]',
  globalDataSourceIcon: '[data-cy="icon-global-datasources"]',
  addNewDataSourceButton: '[data-cy="add-new-data-source-button"]',
  saveButton: '[data-cy="save-button"]',
  appEditButton: '[data-cy="edit-button"]',
  appPreviewButton: '[data-cy="preview-button"]',
  applaunchButton: '[data-cy="launch-button"]',
  editorAppNameInput: '[data-cy="editor-app-name-input"]',
  enablePasswordLoginTitle: '[data-cy="enable-password-login-title"]',
  enablePasswordLoginModal: '[data-cy="modal-message"]',
  onboardingRadioButton: (radioButtonText) => {
    return `[data-cy="${cyParamName(radioButtonText)}-radio-button"]`;
  },
  onboardingRole: (roleText) => {
    return `[data-cy="${cyParamName(roleText)}-role"]`;
  },

  currentWorkspaceName: (workspaceName) => {
    return `[data-cy="${cyParamName(workspaceName)}-current-workspace-name"]`;
  },
  appHeaderLable: '[data-cy="app-header-label"]',

  folderListcard: (folderName) => {
    return `[role="row"]:has([aria-label="Select ${folderName}"])`;
  },

  // Redesigned dashboards list items as rows; each row carries its own data-cy.
  appCard: (appName) => {
    return `[data-cy="${dashboardCyName(appName)}-row"]`;
  },

  appTitle: (appName) => {
    return `[data-cy="${cyParamName(appName)}-title"]`;
  },

  appCardOptions: (options) => {
    return `[role="menuitem"]:contains("${options}")`;
  },

  modalTitle: (title) => {
    return `[data-cy="${cyParamName(title)}-title"]`;
  },
  buttonSelector: (buttonText) => {
    return `[data-cy="${cyParamName(buttonText)}-button"]`;
  },

  folderCardOptions: (folderName) => {
    return `[data-cy="${cyParamName(folderName)}-card-menu-icon"]`;
  },
  deleteFolderOption: (folderName) => {
    return `[data-cy="${cyParamName(folderName)}-delete-folder-option"]`;
  },
  editFolderOption: (folderName) => {
    return `[data-cy="${cyParamName(folderName)}-edit-folder-option"]`;
  },
  inspectorPinIcon: '.d-flex > [data-cy="left-sidebar-inspector"]',
  groupInputFieldLabel: '[data-cy="select-group-label"]',
  // Redesigned list pages (Apps, Modules, Workflows, Data sources…) title themselves with an h1 in main;
  // pages on the older layout keep the header label.
  pageSectionHeader: '[data-cy="dashboard-section-header"], main h1',
  yesButton: '[data-cy="yes-button"]',

  documentationLink: '[data-cy="read-documentation-option-button"]',
  nameLabel: '[data-cy="name-label"]',
  valueLabel: '[data-cy="value-label"]',
  valueInputField: '[data-cy="value-input-field"]',
  yesButton: '[data-cy="yes-button"]',
  pagination: '[data-cy="pagination-section"]',
  workspaceConstantsOption: '[data-cy="workspace-constants-list-item"]',
  nameErrorText: '[data-cy="name-error-text"]',
  valueErrorText: '[data-cy="value-error-text"]',
  releaseButton: '[data-cy="release-version-button"]',
  leftSideBarSettingsButton: '[data-cy="left-sidebar-settings-button"]',
  modalHeader: '[data-cy="modal-header"]',
  modalCloseButton: '[data-cy="modal-close"]',
  modalIcon: '[data-cy="modal-icon"]',
  modalDescription: '[data-cy="modal-description"]',
  backToHomeButton: '[data-cy="back-to-home-button"]',
  createAppTitle: '[data-cy="create-app-title"]',
  appNameLabel: '[data-cy="app-name-label"]',
  appNameInput: '[data-cy="app-name-input"]',
  appNameInfoLabel: '[data-cy="app-name-description-label"]',
  createAppButton: '[data-cy="create-front-end-button"]',
  renameApptitle: '[data-cy="rename-app-title"]',
  // Opens the Rename app modal in the editor header
  // (frontend/src/AppBuilder/Header/EditAppName.jsx:55).
  editAppNameButton: '[data-cy="edit-app-name-button"]',
  renameAppButton: '[data-cy="rename-app-button"]',
  // The dashboard's rename dialog; the editor header renames inline.
  dashboardRenameAppButton: '[data-cy="rename-front-end-button"]',
  deleteAppButton: '[data-cy="delete-front-end-button"]',
  cloneAppTitle: '[data-cy="duplicate-app-title"]',
  cloneAppButton: '[data-cy="duplicate-front-end-button"]',
  appNameErrorLabel: '[data-cy="app-name-error-label"]',
  createAppBuildMode: '[data-cy="create-app-build-mode"]',
  importAppTitle: '[data-cy="import-an-app"]',
  importAppButton: '[data-cy="import-front-end-button"]',
  chooseFromTemplateButton: '[data-cy="more-actions-create-from-template"]',
  CreateAppFromTemplateButton: '[data-cy="create-from-template-title"]',
  createFromTemplateSubmit: '[data-cy="create-from-template-front-end-button"]',
  settingsIcon: '[data-cy="settings-icon"]',
  previewSettings: '[data-cy="preview-settings"]',
  previewText: '[data-cy="preview-chip"]',
  marketplaceOption: '[data-cy="marketplace-option"]',
  backToAppOption: '[data-cy="back-to-app-option"]',
  databaseOption: '[data-cy="database-option"]',
  datasourceOption: '[data-cy="data-source-option"]',
  workspaceConstantsOption: '[data-cy="workspace-constants-option"]',
  label: (labelName) => {
    return `[data-cy="${labelName
      .replace(/\s+|(?<=[\w-])\s+(?=\w)|[^\w\s]/g, "-")
      .toLowerCase()}-label"]`;
  },
  defaultModalTitle: '[data-cy="modal-title"]',
  workspaceConstantsIcon: '[data-cy="icon-workspace-constants"]',
  confirmationButton: '[data-cy="confirmation-button"]',
  modalConfirmButton: '[data-cy="modal-confirm-button"]',
  rightSidebarPlusButton: '[data-cy="left-sidebar-components-button"]',

  textField: (fieldName) => {
    return `[data-cy="${cyParamName(fieldName)}-text-field"]`;
  },
  labelFieldValidation: (fieldName) => {
    return `[data-cy="${cyParamName(fieldName)}-is-required-validation-label"]`;
  },
  labelFieldAlert: (fieldName) => {
    return `[data-cy="${cyParamName(fieldName)}-is-required-field-alert-text"]`;
  },
  pageLogo: 'svg[viewBox="0 0 375 63"], [data-cy="page-logo"]',
};

export const commonWidgetSelector = {
  widgetBox: (widgetName) => {
    return `[data-cy=widget-list-box-${cyParamName(widgetName)}]:eq(0)`;
  },

  draggableWidget: (widgetName) => {
    return `[data-cy=draggable-widget-${cyParamName(widgetName)}]`;
  },
  textInputInputField: (widgetName) => {
    return `[data-cy=input-${cyParamName(widgetName)}]`;
  },
  parameterLabel: (paramName) => {
    return `[data-cy="${cyParamName(paramName)}-widget-parameter-label"]`;
  },

  parameterInputField: (paramName) => {
    return `[data-cy="${cyParamName(paramName)}-input-field"]`;
  },

  parameterTogglebutton: (paramName) => {
    return `[data-cy="${cyParamName(paramName)}-toggle-button"]`;
  },

  parameterFxButton: (paramName, childIndex = "") => {
    return `[data-cy="${cyParamName(paramName)}-fx-button"]${childIndex}`;
  },

  widgetConfigHandle: (widgetName) => {
    // The old `<name>-config-handle` button no longer exists. The button that
    // opens the right Inspector (Properties/Styles/Events) is
    // `<name>-properties-styles-button`
    // (frontend/src/AppBuilder/AppCanvas/ConfigHandle/ConfigHandle.jsx:285).
    return `[data-cy="${cyParamName(widgetName)}-properties-styles-button"]`;
  },

  accordion: (accordionName, index = 0) => {
    // AccordionItem.js:38 builds the data-cy as
    // `widget-accordion-${title.toLowerCase().replace(/\s+/g,'-')}` — spaces
    // become hyphens, so multi-word titles like "Additional actions" →
    // `widget-accordion-additional-actions` (the old space form is stale).
    return `[data-cy="widget-accordion-${accordionName
      .toLowerCase()
      .replace(/\s+/g, "-")}"]:eq(${index})`;
  },

  nodeComponent: (componentName) => {
    return `[data-cy="inspector-node-${componentName.toLowerCase()}"]> .node-key`;
  },
  boxShadowParamInput: (label) => {
    return `[data-cy="box-shadow-${label}-input-field"]`;
  },
  colourPickerInput: (index) => {
    return `[id*="rc-editable-input-"]:eq(${index})`;
  },
  stylePicker: (paramName) => {
    return `[data-cy="${cyParamName(paramName)}-picker"]`;
  },
  stylePickerValueIcon: (paramName) => {
    return `[data-cy="${cyParamName(paramName)}-picker-icon"]`;
  },
  stylePickerValue: (paramName) => {
    return `[data-cy="${cyParamName(paramName)}-value"]`;
  },
  stylePickerFxInput: (paramName) => {
    return `[data-cy="${cyParamName(paramName)}-input-field"]`;
  },
  validationFeedbackMessage: (widgetName) => {
    return `[data-cy="${widgetName.toLowerCase()}-invalid-feedback"]`;
  },

  // Right-Inspector close control is now `inspector-close-button`
  // (Inspector.jsx:707) — was `inspector-close-icon`.
  buttonCloseEditorSideBar: "[data-cy='inspector-close-button']",
  // The right-Inspector tabs are now a custom ToolJetUI <Tabs id="inspector">
  // (frontend/src/ToolJetUI/Tabs/Tabs.jsx) — each tab is a `button[role="tab"]`
  // with NO id/data-cy, only a `.tab-label` span. The old `#inspector-tab-styles`
  // (react-bootstrap id) no longer exists. There are exactly two tabs
  // (Properties, Styles — Inspector.jsx:594-599); Styles is the 2nd nav-link,
  // scoped to the `#inspector` Tabs wrapper.
  buttonStylesEditorSideBar: "#inspector .nav-link:eq(1)",
  WidgetNameInputField: "[data-cy=edit-widget-name]",
  constantInspectorIcon: '[data-cy="inspector-constants-expand-button"]',
  inspectorIcon: '[data-cy="runtime-panel-tab-inspect"]',
  tooltipInputField: "[data-cy='tooltip-input-field']",
  tooltipLabel: "[id=button-tooltip]",
  togglrButton: (value) => `[data-cy="togglr-button-${value}"]`,
  // Radix, not bootstrap's `.tooltip-inner`. Renders its content twice (once
  // VisuallyHidden), so scope every match with .first() or `have.text` sees it doubled.
  widgetTooltip: '[data-cy="widget-tooltip"]',
  homePageLogo: '[data-cy="home-page-logo"]',

  noEventHandlerMessage: "[data-cy='no-items-banner']",
  addEventHandlerLink: "[data-cy='add-event-handler']",
  addMoreEventHandlerLink: '[data-cy="add-event-handler"]',
  eventHandlerCard: "[data-cy='event-handler-card']",
  alertMessageInputField: "[data-cy='alert-message-input-field']",
  eventSelection: '[data-cy="event-selection"]',
  actionSelection: '[data-cy="action-selection"]',
  eventComponentSelection:
    '[data-cy="action-options-component-selection-field"]',
  eventComponentActionSelection:
    '[data-cy="action-options-action-selection-field"]',
  componentTextInput: '[data-cy="action-options-text-input-field"]',
  changeLayoutButton: "[data-cy= 'change-layout-button']",
  changeLayoutToMobileButton: '[data-cy="button-change-layout-to-mobile"]',
  changeLayoutToDesktopButton: '[data-cy="button-change-layout-to-desktop"]',

   sidebarinspector: "[data-cy='runtime-panel-tab-inspect']",

  appHistoryButton: "[data-cy='left-sidebar-app-history-button']",
  appHistoryCloseButton: "[data-cy='left-sidebar-close-button']",
  appHistoryHeaderTitle: ".app-history-header .tj-panel-header__title",
  historyTimeline: ".history-timeline",
  historyDateGroup: ".history-date",
  historyEntry: ".history-entry",
  historyEntryName: ".entry-name",

  inspectorNodeComponents: "[data-cy='inspector-node-components']> .node-key",
  nodeComponentValue: "[data-cy='inspector-node-value']> .mx-2",
  nodeComponentValues: "[data-cy='inspector-node-values']> .node-key",
  slugAccept: '[data-cy="app-slug-accepted-label"]',
  widgetDocumentationLink: "[data-cy='widget-documentation-link']",

  boxShadowDefaultParam: ["x", "y", "blur", "spread"],
  colourPickerParent: "[data-cy='color-picker-parent']",
  inputBoxShadow: "[data-cy= 'input-box-shadow']",
  boxShadowColorPicker: "[data-cy='box-shadow-picker']",
  textInputWidget: '[data-cy="draggable-widget-textinput1"]',
  editorPreviewLink: '[data-cy="editor-preview-Link"]',
  previewButton: `[data-cy="editor-preview-button"]`,
  defaultValueInputField: '[data-cy="default-value-input-field"]',
  alertInfoText: '[data-cy="alert-info-text"]',
  shareAppButton: '[data-cy="editor-app-share-button"]',
  shareModalElements: {
    modalHeader: '[data-cy="modal-header"]',
    makePublicAppToggleLabel: '[data-cy="make-public-app-label"]',
    shareableAppLink: '[data-cy="shareable-app-link-label"]',
    // iframeLinkLabel: '[data-cy="iframe-link-label"]',
    // ifameLinkCopyButton: '[data-cy="iframe-link-copy-button"]',
  },
  copyAppLinkButton: '[data-cy="copy-app-link-button"]',
  makePublicAppToggle: '[data-cy="make-application-public-toggle"]',
  appLink: '[data-cy="app-link"]',
  appNameSlugInput: '[data-cy="app-name-slug-input"]',
  iframeLink: '[data-cy="iframe-link"]',
  modalCloseButton: '[data-cy="modal-close-button"]',
  iframeLinkLabel: '[data-cy="iframe-link-label"]',
  ifameLinkCopyButton: '[data-cy="iframe-link-copy-button"]',
  appSlugLabel: '[data-cy="unique-app-slug-label"]',
  appSlugInput: '[data-cy="app-slug-input-field"]',
  appSlugInfoLabel: '[data-cy="helper-text"]',
  appLinkLabel: '[data-cy="app-link-label"]',
  appLinkField: '[data-cy="app-link-field"]',
  appSlugErrorLabel: '[data-cy="app-slug-error-label"]',
  appLinkSucessLabel: '[data-cy="app-link-success-label"]',
  enterpriseGradientSmIcon: '[data-cy="enterprise-gradient-sm-icon"]',
};

export const commonQuerySelectors = {
  queryNameList: (queryName) => {
    return `[data-cy="list-query-${cyParamName(queryName)}"] > .text-truncate`;
  },
  queryActionButton: (action) => {
    return `[data-cy="query-card-${cyParamName(action)}-button"]`;
  },
  queryEditInputField: '[data-cy="query-edit-input-field"]',
};

export const inspectorSelectors = {
  inspectorNode: (nodeName) => {
    return `[data-cy="inspector-${cyParamName(nodeName)}-node"]`;
  },
  inspectorGlobalsExpandButton: (nodeName) => {
    return `[data-cy="inspector-${cyParamName(nodeName)}-expand-button"]`;
  },
  inspectorSubNode: (subNodeName) => {
    return `[data-cy="inspector-${cyParamName(subNodeName)}-subnode-label"]`;
  },
  inspectorNodeLabel: (labelName) => {
    return `[data-cy="inspector-${cyParamName(labelName)}-label"]`;
  },
  inspectorNodeValue: (nodeName) => {
    return `[data-cy="inspector-${cyParamName(nodeName)}-value"]`;
  },
};

export const whiteLabelSelectors = {
  navWhiteLabellingListItem: '[data-cy="white-labelling-list-item"]',
  breadcrumbPageTitle: '[data-cy="breadcrumb-page-title"]',
  appLogoInput: '[data-cy="input-field-app-logo"]',
  pageTitleInput: '[data-cy="input-field-page-title"]',
  favIconInput: '[data-cy="input-field-fav-icon"]',
  loginBannerInput: '[data-cy="input-field-login-banner"]',
  appLogoHelpText: '[data-cy="app-logo-help-text"]',
  favIconHelpText: '[data-cy="fav-icon-help-text"]',
  cancelButton: '[data-cy="cancel-button"]',
  saveButton: '[data-cy="save-button"]',
  tooljetHeaderImg: ".tooljet-header img",
  faviconLink: 'link[rel="icon"]',
  poweredByBanner: '[data-cy="powered-tj-banner"]',
  homePageLogoImg: '[data-cy="home-page-logo"] img',
  passwordInput: '[data-cy="password-input"]',
  signUpButton: '[data-cy="sign-up-button"]',
  signupInfo: '[data-cy="signup-info"]',
  signupRedirectText: '[data-cy="signup-info"]',

  smtpListItem: '[data-cy="email-protocol-(smtp)-list-item"]',
  smtpHostInput: '[data-cy="input-field-host"]',
  smtpPortInput: '[data-cy="input-field-port"]',
  smtpUserInput: '[data-cy="input-field-user"]',
  smtpPasswordInput: '[data-cy="input-field-password"]',
};
