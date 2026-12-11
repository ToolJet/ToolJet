import { fake } from "Fixtures/fake";
import { workflowSelector } from "Selectors/platform/workflows";
import {
  buildLinearWorkflow,
  runWorkflowFromEditor,
  findExecutionNode,
  cleanupWorkflows,
} from "Support/utils/workflows/workFlows";
import { workflowsText } from "Texts/platform/workflows";

const data = {};

describe("Workflows - run inspection in the logs panel", () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = `${fake.lastName.toLowerCase()}-logs-${Date.now()}`;
  });

  afterEach(() => {
    cleanupWorkflows([data.workflowName]);
  });

  it("should show each step's input and output for a finished run [ATC-01]", () => {
    cy.apiCreateWorkflow(data.workflowName);
    cy.openWorkflow();

    buildLinearWorkflow({
      blockLabel: workflowsText.runjsNodeLabel,
      nodeName: workflowsText.runjs,
      inputField: workflowsText.runjsInputField,
      query: workflowsText.runjsNodeCode,
      responseReturn: workflowsText.responseNodeQuery,
    });

    runWorkflowFromEditor().then((result) => {
      expect(result.executionStatus).to.equal("completed");
      data.executionId = result.executionId;
    });

    cy.get(workflowSelector.logsPanel).should("be.visible");
    cy.get(workflowSelector.runLogRow).first().click();

    cy.get(workflowSelector.runNodeName(workflowsText.runjs)).click();
    cy.get(workflowSelector.runNodeTab("input")).click();
    cy.get(workflowSelector.optionsColumn)
      .should("contain.text", workflowsText.jsonKeyPlaceholder)
      .and("contain.text", workflowsText.jsonValuePlaceholder);

    cy.get(workflowSelector.runNodeTab("output")).click();
    cy.get(workflowSelector.optionsColumn).should(
      "contain.text",
      workflowsText.jsonValuePlaceholder
    );

    cy.then(() =>
      cy.apiGetWorkflowExecutionNodes(data.executionId).then((nodes) => {
        const step = findExecutionNode(nodes, workflowsText.runjs);
        expect(step.executed).to.equal(true);
        expect(step.result.data).to.deep.equal({
          [workflowsText.jsonKeyPlaceholder]: workflowsText.jsonValuePlaceholder,
        });
      })
    );
  });
});
