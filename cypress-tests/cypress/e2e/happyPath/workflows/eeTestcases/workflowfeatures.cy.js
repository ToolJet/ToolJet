import { fake } from "Fixtures/fake";
import { workflowSelector } from "Selectors/platform/workflows";
import {
  buildLinearWorkflow,
  enterJsonInputInStartNode,
  verifyPreviewOutputText,
  verifyTextInResponseOutputLimited,
  createPostgresDataSource,
  runWorkflowFromEditor,
  cleanupDataSources,
} from "Support/utils/workflows/workFlows";
import { workflowsText } from "Texts/platform/workflows";


const data = {};

describe("Workflows - payloads and node preview", () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = fake.lastName.toLowerCase().replaceAll("[^A-Za-z]", "");
    data.childWorkflowName = fake.lastName
      .toLowerCase()
      .replaceAll("[^A-Za-z]", "");
    data.parentWorkflowName = `${data.workflowName}-parent`;
  });

  it("A long string passed through start trigger params survives the run intact", () => {
    cy.apiCreateWorkflow(data.workflowName);
    cy.openWorkflow();

    buildLinearWorkflow({
      startJson: workflowsText.longStringJsonText,
      blockLabel: workflowsText.runjsNodeLabel,
      nodeName: workflowsText.runjs,
      inputField: workflowsText.runjsInputField,
      query: workflowsText.runjsNodeCode,
      responseReturn: workflowsText.responseNodeQuery,
    });

    cy.verifyTextInResponseOutput(workflowsText.longStringJsonText);

    cy.apiDeleteWorkflow(data.workflowName);
  });

  it("Previewing a node shows its output before the workflow is run", () => {
    cy.apiCreateWorkflow(data.workflowName);
    cy.openWorkflow();

    enterJsonInputInStartNode();
    cy.connectDataSourceNode(workflowsText.runjsNodeLabel);

    cy.get(workflowSelector.nodeName(workflowsText.runjs)).click({
      force: true,
    });
    cy.get(workflowSelector.inputField(workflowsText.runjsInputField))
      .click({ force: true })
      .realType(workflowsText.runjsNodeCode, { delay: 50 });

    verifyPreviewOutputText(workflowsText.jsonValuePlaceholder);

    cy.get("body").click(50, 50);
    cy.wait(500);

    cy.connectNodeToResponseNode(
      workflowsText.runjs,
      workflowsText.responseNodeQuery
    );
    cy.verifyTextInResponseOutput(workflowsText.jsonValuePlaceholder);

    cy.apiDeleteWorkflow(data.workflowName);
  });

  it("A large dataset reaches the response output without breaking the viewer", () => {
    cy.apiCreateWorkflow(data.workflowName);
    cy.openWorkflow();

    buildLinearWorkflow({
      blockLabel: workflowsText.runjsNodeLabel,
      nodeName: workflowsText.runjs,
      inputField: workflowsText.runjsInputField,
      query: workflowsText.runjsNodeQueryForLargedataSet,
      responseReturn: workflowsText.responseNodeQuery,
      typeOptions: { parseSpecialCharSequences: false, delay: 0 },
    });

    // The viewer cannot expand 30,000 nodes, so expansion is capped.
    verifyTextInResponseOutputLimited(
      workflowsText.responseNodeExpectedValueTextForLargeDataset
    );

    cy.apiDeleteWorkflow(data.workflowName);
  });


  it("should run a child workflow with a data source query from a Run Workflow node and return its rows [ATC-01]", () => {
    const dataSourceName = `cypress-${data.childWorkflowName}-manual-pgsql`;
    createPostgresDataSource(dataSourceName);

    cy.apiCreateWorkflow(data.childWorkflowName);
    cy.openWorkflow();

    buildLinearWorkflow({
      blockLabel: dataSourceName,
      nodeName: workflowsText.postgresqlNodeName,
      inputField: workflowsText.pgsqlQueryInputField,
      query: workflowsText.postgresNodeQuery,
      responseReturn: workflowsText.postgresResponseNodeQuery,
      clearBeforeTyping: true,
    });
    verifyTextInResponseOutputLimited(workflowsText.postgresExpectedValue);

    cy.apiCreateWorkflow(data.parentWorkflowName);
    cy.openWorkflow();
    enterJsonInputInStartNode();
    cy.connectDataSourceNode(workflowsText.workflowNodeLabel);

    cy.get(workflowSelector.nodeName(workflowsText.workflowNode)).click({
      force: true,
    });

    cy.get(workflowSelector.workflowSelectInput)
      .eq(1)
      .type(data.childWorkflowName, { force: true });
    cy.get(".react-select__option")
      .contains(data.childWorkflowName)
      .click({ force: true });

    cy.get("body").click(50, 50);
    cy.wait(500);

    cy.connectNodeToResponseNode(
      workflowsText.workflowNode,
      workflowsText.workflowResponseNodeQuery
    );

    runWorkflowFromEditor().then((result) => {
      expect(result.executionStatus).to.equal("completed");
      expect(JSON.stringify(result.data)).to.include(workflowsText.postgresExpectedValue);
    });

    // The parent references the child, so it has to go first.
    cy.apiDeleteWorkflow(data.parentWorkflowName);
    cy.apiDeleteWorkflow(data.childWorkflowName);
    cleanupDataSources([dataSourceName]);
  });
});
