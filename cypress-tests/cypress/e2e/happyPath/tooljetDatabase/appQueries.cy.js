import { fake } from 'Fixtures/fake';
import { tooljetDatabaseSelectors } from 'Selectors/tooljetDatabase/tooljetDatabase';
import { dataSourceSelector } from 'Selectors/marketplace/dataSource';
import {
  getEnvironmentIds,
  uniqueTableName,
  plainColumn,
  apiCreateTable,
  apiSeedSql,
  apiSelectRows,
  apiDropTables,
} from 'Support/utils/tooljetDatabase/tooljetDatabaseApi';
import {
  chooseTooljetDbTableAndOperation,
  setTooljetDbCreateRowColumn,
} from 'Support/utils/tooljetDatabase/tooljetDatabaseQuery';
import { openQueryPanel } from 'Support/utils/appBuilder/querymanager/queryPanel';

const queryName = 'tjdbQuery';

// The editor's run route answers 201 for every outcome; the body's status says whether the query worked.
const runQueryAndWait = () => {
  cy.intercept('POST', '/api/data-queries/*/versions/*/run/*').as('runQuery');
  cy.get(dataSourceSelector.queryCreateAndRunButton).click();
  return cy.wait('@runQuery').then(({ response }) => {
    expect(response.statusCode).to.equal(201);
    return response.body;
  });
};

const codeHinterNextTo = (labelSelector) => cy.get(labelSelector).parent().find('.cm-content[contenteditable="true"]');

describe('ToolJet Database queries built in the app editor', () => {
  const data = {};
  let tableNames = [];

  beforeEach(() => {
    tableNames = [];
    cy.apiLogin();
    getEnvironmentIds().then((envs) => {
      data.devEnvId = envs.development;
    });
    data.tableName = uniqueTableName('qa_app_query');
    tableNames.push(data.tableName);
    apiCreateTable(data.tableName, [plainColumn('name')]).then((id) => {
      data.tableId = id;
    });
    cy.then(() =>
      apiSeedSql(data.tableId, "INSERT INTO {{self}} (name) VALUES ('alpha'), ('beta'), ('gamma')", data.devEnvId)
        .its('status')
        .should('equal', 201)
    );

    cy.apiCreateApp(`${fake.companyName}-tjdb-query-${Date.now()}`);
    cy.apiAddQueryToApp({
      queryName,
      options: { operation: '', transformationLanguage: 'javascript', enableTransformation: false },
      dataSourceName: 'tooljetdbdefault',
      dsKind: 'tooljetdb',
    });
    cy.openApp();
    openQueryPanel();
    cy.get(`[data-cy="list-query-${queryName.toLowerCase()}"]`).click();
  });

  afterEach(() => {
    cy.apiLogin();
    apiDropTables(tableNames);
    cy.apiDeleteApp();
  });

  it('should build a list-rows query in the editor and return the table rows [ATC-01]', () => {
    chooseTooljetDbTableAndOperation(data.tableName, 'List rows');

    runQueryAndWait().then((body) => {
      expect(body.status).to.equal('ok');
      expect(body.data.map((row) => row.name)).to.include.members(['alpha', 'beta', 'gamma']);
    });
  });

  it('should create a row from a query built in the editor [ATC-02]', () => {
    data.rowValue = `row-${Date.now()}`;
    chooseTooljetDbTableAndOperation(data.tableName, 'Create row');
    setTooljetDbCreateRowColumn('name', data.rowValue);

    runQueryAndWait().then((body) => {
      expect(body.status).to.equal('ok');
    });
    cy.then(() =>
      apiSelectRows(data.tableId, data.devEnvId).then((rows) => {
        expect(rows.map((row) => row.name)).to.include(data.rowValue);
      })
    );
  });

  it('should run a SQL-mode query and return its rows [ATC-03]', () => {
    cy.get(tooljetDatabaseSelectors.querySqlModeTab).click();
    cy.get(tooljetDatabaseSelectors.querySqlInput)
      .clearAndTypeOnCodeMirror('')
      .clearAndTypeOnCodeMirror(`SELECT name FROM ${data.tableName} ORDER BY name`);

    runQueryAndWait().then((body) => {
      expect(body.status).to.equal('ok');
      // source: SQL-mode results come back in data.results (lts query run path)
      expect(JSON.stringify(body.data)).to.include('alpha');
    });
  });

  it('should page rows with limit and offset and fail a non-numeric limit [ATC-04]', () => {
    chooseTooljetDbTableAndOperation(data.tableName, 'List rows');
    codeHinterNextTo('[data-cy="label-column-limit"]').clearAndTypeOnCodeMirror('2');
    codeHinterNextTo('[data-cy="label-column-offset"]').clearAndTypeOnCodeMirror('1');

    runQueryAndWait().then((body) => {
      expect(body.status).to.equal('ok');
      expect(body.data).to.have.length(2);
    });

    codeHinterNextTo('[data-cy="label-column-limit"]').clearAndTypeOnCodeMirror('abc');
    runQueryAndWait().then((body) => {
      expect(body.status).to.equal('failed');
      expect(body.message).to.equal('An incorrect limit value.');
    });
  });
});
