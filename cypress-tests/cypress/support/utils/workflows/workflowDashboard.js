
/**
 * @tjType   dashboardRunId.create
 * @tjBlock  workflows
 * @tjUsage  dashboardRunId()
 */
export const dashboardRunId = () => {
  const now = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  return `wfdash-${pad(now.getHours())}${pad(now.getMinutes())}-${Date.now().toString(36).slice(-4)}`;
};

// workflows: publish, promote to production and release the current workflow; the multi-environment licence needs the version in production before release.
/**
 * @tjType   workflow.release
 * @tjBlock  workflows
 * @tjUsage  releaseCurrentWorkflow()
 */
export const releaseCurrentWorkflow = () =>
  cy.getAuthHeaders().then((headers) => {
    const workflowId = Cypress.env("workflowId");
    const call = (method, path, body) =>
      cy.request({ method, url: `${Cypress.env("server_host")}/api${path}`, headers, body });
    return call("GET", `/apps/${workflowId}`).then((app) => {
      const version = app.body.editing_version;
      Cypress.env("releasedVersionName", version.name);
      call("PUT", `/v2/apps/${workflowId}/versions/${version.id}`, {
        is_user_switched_version: false,
        name: version.name,
        description: "",
        status: "PUBLISHED",
      });
      cy.apiGetEnvironments().then((environments) => {
        const ordered = [...environments].sort((a, b) => a.priority - b.priority);
        call("PUT", `/v2/apps/${workflowId}/versions/${version.id}/promote`, { currentEnvironmentId: ordered[0].id });
        call("PUT", `/v2/apps/${workflowId}/versions/${version.id}/promote`, { currentEnvironmentId: ordered[1].id });
      });
      return call("PUT", `/apps/${workflowId}/release`, { versionToBeReleased: version.id })
        .its("status")
        .should("equal", 200);
    });
  });

/**
 * @tjType   emptyWorkspace.use
 * @tjBlock  workflows
 * @tjUsage  withEmptyWorkspace(name, () => visitWorkflowsList())
 */
export const withEmptyWorkspace = (name, block) => {
  const slug = name.toLowerCase();
  cy.apiCreateWorkspace(name, slug).then((response) => {
    const workspace = { id: response.body.organization_id || response.body.id, slug };
    // Leave the open page first: its late requests get a 401 once the session moves to the new workspace, and the app reloads on a 401.
    cy.window().then((win) => win.location.replace("about:blank"));
    cy.apiLogin("dev@tooljet.io", "password", workspace.id);
    cy.then(() => block(workspace));
    cy.apiLogin();
    cy.apiArchiveWorkspace(workspace.id);
  });
};

/**
 * @tjType   workflowsList.visit
 * @tjBlock  workflows
 * @tjUsage  visitWorkflowsList()
 */
export const visitWorkflowsList = (workspaceSlug = Cypress.env("workspaceId")) => {
  cy.intercept({ method: "GET", pathname: "/api/v2/apps", query: { type: "workflow" } }).as("workflowsList");
  cy.visit(`/${workspaceSlug}/workflows`);
  cy.wait("@workflowsList", { timeout: 90000 });
  cy.get('[data-cy="workflows-tab"][data-state="active"]', { timeout: 30000 }).should("be.visible");
};
