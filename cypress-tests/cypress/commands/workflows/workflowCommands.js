import { commonSelectors } from "Selectors/common";
import { workflowSelector, approvalQuerySelector } from "Selectors/platform/workflows";
import { viewAppCardOptions } from "Support/utils/common";
import { navigateBackToWorkflowsDashboard } from "Support/utils/workflows/workFlows";
import { openQueriesPanel } from "Support/utils/appBuilder/querymanager/queries";
import { commonText } from "Texts/common";
import { workflowsText } from "Texts/platform/workflows";

Cypress.Commands.add("createWorkflowApp", (workflowName) => {
  cy.get(workflowSelector.globalWorkFlowsIcon).click();
  cy.get(workflowSelector.workflowsCreateButton).click();
  cy.get(workflowSelector.workFlowNameInputField).type(workflowName);
  cy.get(workflowSelector.createWorkFlowsButton).click();
});

/**
 * @tjType   dataSourceNode.connect
 * @tjBlock  workflows
 * @tjUsage  cy.connectDataSourceNode(dataSourceName)
 */
Cypress.Commands.add("connectDataSourceNode", (nodeType) => {
  cy.get(workflowSelector.startNodeHandleRight).trigger("mousedown", {
    button: 0,
    force: true,
  });

  cy.get(".react-flow__pane")
    .trigger("mousemove", { clientX: 600, clientY: 300, force: true })
    .wait(500)
    .trigger("mouseup", { force: true });

  cy.contains(nodeType, { timeout: 5000 })
    .scrollIntoView()
    .click({ force: true });
});

/**
 * @tjType   text.verify
 * @tjBlock  workflows
 * @tjUsage  cy.verifyTextInResponseOutput(workflowsText.responseNodeExpectedValueText)
 */
Cypress.Commands.add("verifyTextInResponseOutput", (expectedText) => {
  cy.get(workflowSelector.workflowRunButton).should("not.be.disabled");
  cy.get(workflowSelector.workflowRunButton).click();
  cy.get(workflowSelector.workflowLogs).should(
    "contain.text",
    workflowsText.workflowRunhelperText
  );
  cy.verifyResponseNodeOutput(expectedText);
});

/**
 * @tjType   responseNodeOutput.verify
 * @tjBlock  workflows
 * @tjUsage  cy.verifyResponseNodeOutput("122")
 */
Cypress.Commands.add("verifyResponseNodeOutput", (expectedText) => {
  cy.get('[data-cy="response1-node-name"]').click();
  cy.wait(500);
  cy.get('[data-cy="tab-output"]').click();

  cy.wait(500);
  cy.get("body").then(($body) => {
    if (
      $body
        .find("span.node-key")
        .filter((_, el) => el.innerText === workflowsText.responseNodeKey)
        .length
    ) {
      cy.contains("span.node-key", workflowsText.responseNodeKey, {
        timeout: 3000,
      })
        .click({ force: true })
        .wait(300);
    }
  });

  cy.get("body").then(($body) => {
    const icons = $body.find("span.json-tree-node-icon");
    if (icons.length > 0) {
      cy.wrap(icons).each(($el) => {
        if ($el[0].style.transform === "rotate(0deg)") {
          cy.wrap($el).click({ force: true }).wait(200);
        }
      });
    }
  });

  cy.get(".json-tree-valuetype", { timeout: 3000 }).then(($vals) => {
    const texts = [...$vals].map((el) => el.innerText.trim());
    const match = texts.some((txt) => txt.includes(expectedText));
    expect(
      match,
      `Expected some value to include "${expectedText}", but got:\n\n${texts.join("\n")}`
    ).to.be.true;
  });
});

/**
 * @tjType   nodeToResponseNode.connect
 * @tjBlock  workflows
 * @tjUsage  cy.connectNodeToResponseNode(workflowsText.runjs, workflowsText.responseNodeQuery)
 */
Cypress.Commands.add(
  "connectNodeToResponseNode",
  (nodeTitle, returnStatement) => {
    cy.get(workflowSelector.nodeName(nodeTitle))
      .should("exist")
      .parents(".react-flow__node")
      .as("sourceNode");

    cy.get(workflowSelector.nodeHandleRight(nodeTitle)).trigger("mousedown", {
      button: 0,
      force: true,
    });

    cy.get(".react-flow__pane")
      .trigger("mousemove", { clientX: 800, clientY: 400, force: true })
      // Same pause as connectDataSourceNode: releasing straight after the move
      // drops the line before the canvas has started drawing it, so no node menu opens.
      .wait(500)
      .trigger("mouseup", { force: true });

    cy.wait(500);

    cy.contains(workflowsText.responseNodeLabel, { timeout: 5000 }).click({
      force: true,
    });
    cy.wait(500);

    cy.get(workflowSelector.nodeName(workflowsText.responseNodeName))
      .parents(".react-flow__node")
      .click({ force: true });

    cy.get('.cm-content[contenteditable="true"]')
      .clearAndTypeOnCodeMirror("")
      .clearAndTypeOnCodeMirror("")
      .clearAndTypeOnCodeMirror(returnStatement);

    cy.get("body").click(50, 50);
    cy.wait(500);
  }
);

Cypress.Commands.add("deleteWorkflow", (workflowName) => {
  cy.intercept("DELETE", "/api/apps/*").as("appDeleted");
  navigateBackToWorkflowsDashboard();
  cy.get(commonSelectors.appCard(workflowName))
    .realHover()
    .find(commonSelectors.appCardOptionsButton)
    .realHover()
    .click();
  cy.get(workflowSelector.deleteWorkFlowOption).click();
  cy.get(commonSelectors.buttonSelector(commonText.modalYesButton)).click();
  cy.wait("@appDeleted");
});

Cypress.Commands.add("deleteWorkflowfromDashboard", (workflowName) => {
  cy.intercept("DELETE", "/api/apps/*").as("appDeleted");
  cy.get(commonSelectors.appCard(workflowName))
    .realHover()
    .find(commonSelectors.appCardOptionsButton)
    .realHover()
    .click();
  cy.get(workflowSelector.deleteWorkFlowOption).click();
  cy.get(commonSelectors.buttonSelector(commonText.modalYesButton)).click();
  cy.wait("@appDeleted");
});

/**
 * @tjType   workflowApp.export
 * @tjBlock  workflows
 * @tjUsage  cy.exportWorkflowApp(workflowName)
 */
Cypress.Commands.add(
  "exportWorkflowApp",
  (workflowName, fixtureFile = "cypress/fixtures/exportedApp.json") => {
    navigateBackToWorkflowsDashboard();
    viewAppCardOptions(workflowName);

    cy.get(commonSelectors.appCardOptions(workflowsText.exportWFOption))
      .click();

    cy.get('[data-cy="modal-component"]').should("be.visible");
    cy.get('[data-cy="export-selected-version-button"]').click();

    cy.wait(2000);

    cy.exec("ls -t ./cypress/downloads/ | head -1").then((result) => {
      const downloadedAppExportFileName = result.stdout.trim();
      const filePath = `./cypress/downloads/${downloadedAppExportFileName}`;
      cy.readFile(filePath, { timeout: 15000 }).then((json) => {
        cy.writeFile(fixtureFile, json);
      });
    });
    
    cy.deleteWorkflowfromDashboard(workflowName);
  }
);

/**
 * @tjType   workflowsQuery.add
 * @tjBlock  workflows
 * @tjUsage  cy.addWorkflowsQueryInApp()
 */
Cypress.Commands.add("addWorkflowsQueryInApp", () => {
  openQueriesPanel();
  // A picker opened before the data source list has loaded grows past the top of the window and
  // stays there, with this option out of reach. Open it once to know the list is in, then reopen.
  cy.get(workflowSelector.showDSPopoverButton).should("be.visible").click();
  cy.get(workflowSelector.workflowDataSourceOption).should("exist");
  cy.get(workflowSelector.showDSPopoverButton).click();
  cy.get(workflowSelector.workflowDataSourceOption).should("not.exist");
  cy.get(workflowSelector.showDSPopoverButton).click();
  // Picking the data source creates the query under a temporary id. When that save returns, the
  // query panel is rebuilt with the real id, which closes a select menu opened before it.
  // The first autosave can only be sent with the real id, so wait for it as well.
  cy.intercept("POST", "/api/data-queries/data-sources/*/versions/*").as("workflowsQueryCreated");
  cy.intercept("PATCH", "/api/data-queries/*/versions/*").as("workflowsQueryAutosaved");
  cy.get(workflowSelector.workflowDataSourceOption).should("be.visible").click();
  cy.wait("@workflowsQueryCreated").its("response.statusCode").should("be.oneOf", [200, 201]);
  cy.wait("@workflowsQueryAutosaved").its("response.statusCode").should("eq", 200);
  cy.get(approvalQuerySelector.operationControl).should("be.visible");
});

/**
 * @tjType   workflow.add
 * @tjBlock  workflows
 * @tjUsage  cy.addWorkflowInApp(data.workflowName)
 */
Cypress.Commands.add("addWorkflowInApp", (workflowName) => {
  cy.addWorkflowsQueryInApp();
  cy.get(workflowSelector.queryRenameInput).clear().type(workflowName);
  cy.get(workflowSelector.workflowQuerySelectControl).click();
  cy.get(workflowSelector.workflowSelectInput).realType(workflowName);
  // The trigger is authorized against the saved query, so callers must not run it
  // until the selected workflow has been saved.
  cy.intercept("PATCH", "/api/data-queries/**", (req) => {
    if (req.body?.options?.workflowId) req.alias = "workflowQuerySaved";
  });
  cy.get(workflowSelector.workflowQuerySelectOption)
    .contains(new RegExp(`^${workflowName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`))
    .click();
  cy.wait("@workflowQuerySaved").its("response.statusCode").should("eq", 200);
});
