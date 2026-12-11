import { fake } from "Fixtures/fake";
import { workflowSelector } from "Selectors/platform/workflows";
import {
  enterJsonInputInStartNode,
  runWorkflowFromEditor,
  cleanupWorkflows,
} from "Support/utils/workflows/workFlows";
import {
  apiCreateTable,
  apiSeedSql,
  apiSelectRows,
  apiDropTable,
  getEnvironmentIds,
  plainColumn,
  uniqueTableName,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";
import {
  chooseTooljetDbTableAndOperation,
  setTooljetDbCreateRowColumn,
} from "Support/utils/tooljetDatabase/tooljetDatabaseQuery";
import { workflowsText } from "Texts/platform/workflows";

const data = {};

const addTooljetDbStep = (operation) => {
  enterJsonInputInStartNode();
  cy.connectDataSourceNode(workflowsText.tooljetDbNodeLabel);
  cy.get(workflowSelector.nodeName(workflowsText.tooljetDbNode)).click({
    force: true,
  });
  chooseTooljetDbTableAndOperation(data.tableName, operation);
};

const wireResponseAndRun = () => {
  cy.get("body").click(50, 50);
  cy.connectNodeToResponseNode(
    workflowsText.tooljetDbNode,
    workflowsText.tooljetDbResponseNodeQuery
  );
  return runWorkflowFromEditor();
};

// The editor runs the draft, which uses the development environment's tables.
describe("Workflows - ToolJet DB step", () => {
  beforeEach(() => {
    cy.apiLogin();
    cy.visit("/");
    data.workflowName = `${fake.lastName.toLowerCase()}-tjdb-${Date.now()}`;
    data.tableName = uniqueTableName("wf_tjdb");
    data.rowValue = `row-${Date.now()}`;
    apiCreateTable(data.tableName, [plainColumn("name")]).then((tableId) => {
      data.tableId = tableId;
    });
    getEnvironmentIds().then((envs) => {
      data.devEnvId = envs.development;
    });
  });

  afterEach(() => {
    cleanupWorkflows([data.workflowName]);
    apiDropTable(data.tableName);
  });

  it("should list a table's rows from a ToolJet DB step and return them from the run [ATC-01]", () => {
    cy.then(() =>
      apiSeedSql(
        data.tableId,
        `INSERT INTO {{self}} (name) VALUES ('${data.rowValue}')`,
        data.devEnvId
      )
        .its("status")
        .should("equal", 201)
    );

    cy.apiCreateWorkflow(data.workflowName);
    cy.openWorkflow();
    addTooljetDbStep(workflowsText.tooljetDbListRows);

    wireResponseAndRun().then((result) => {
      expect(result.executionStatus).to.equal("completed");
      expect(JSON.stringify(result.data)).to.include(data.rowValue);
    });
    cy.verifyResponseNodeOutput(data.rowValue);
  });

  it("should create a row from a ToolJet DB step and store it in the table [ATC-02]", () => {
    cy.apiCreateWorkflow(data.workflowName);
    cy.openWorkflow();
    addTooljetDbStep(workflowsText.tooljetDbCreateRow);

    setTooljetDbCreateRowColumn("name", data.rowValue);

    wireResponseAndRun().then((result) => {
      expect(result.executionStatus).to.equal("completed");
    });

    cy.then(() =>
      apiSelectRows(data.tableId, data.devEnvId).then((rows) => {
        expect(rows.map((row) => row.name)).to.include(data.rowValue);
      })
    );
  });
});
