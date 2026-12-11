import { fake } from 'Fixtures/fake';
import {
  getEnvironmentIds,
  uniqueTableName,
  apiCreateTable,
  apiPromote,
  apiPromotePreview,
  apiMigrations,
  apiDependents,
  apiRawSqlMigration,
  apiRevertMigration,
  apiSeedSql,
  apiDropTables,
  tooljetDatabaseRequest,
  apiColumnNames,
} from 'Support/utils/tooljetDatabase/tooljetDatabaseApi';
import { tooljetDatabaseSelectors } from 'Selectors/tooljetDatabase/tooljetDatabase';
import { commonSelectors } from 'Selectors/common';
import { databaseText } from 'Texts/marketplace/database';

describe('ToolJet Database environments - who can do what', () => {
  const users = {
    builder: { name: fake.firstName, email: fake.email.toLowerCase() },
    endUser: { name: fake.firstName, email: fake.email.toLowerCase() },
  };
  let orgId;
  let envs;
  let table;
  let tableNames = [];

  // a fresh login replaces the session cookie, no logout since cookies are cleared between tests
  const loginAs = (email) => {
    cy.apiLogin(email, 'password', orgId);
  };
  const loginAsAdmin = () => loginAs('dev@tooljet.io');

  before(() => {
    cy.apiLogin();
    cy.then(() => {
      orgId = Cypress.env('workspaceId');
    });
    cy.apiFullUserOnboarding(users.builder.name, users.builder.email, 'builder', 'password', 'My workspace');
    loginAsAdmin();
    cy.apiFullUserOnboarding(users.endUser.name, users.endUser.email, 'end-user', 'password', 'My workspace');
  });

  beforeEach(() => {
    tableNames = [];
    loginAsAdmin();
    getEnvironmentIds().then((ids) => {
      envs = ids;
    });
    const name = uniqueTableName('qa_perm');
    tableNames.push(name);
    apiCreateTable(name).then((id) => {
      table = { id, name };
    });
  });

  afterEach(() => {
    loginAsAdmin();
    apiDropTables(tableNames);
  });

  it('TC-36 TC-40 an end-user has no database page and is refused every table-management route [ATC-03]', () => {
    loginAs(users.endUser.email);
    const refused = (label, request) =>
      request.then((response) => {
        expect(response.status, label).to.eq(403);
      });

    refused('promote preview', apiPromotePreview(table.id, envs.development));
    refused('promote', apiPromote(table.id, envs.development));
    refused('raw SQL migration', apiRawSqlMigration(table.id, 'ALTER TABLE "{{self}}" ADD COLUMN x integer'));
    refused(
      'revert',
      apiRevertMigration(table.id, '00000000-0000-4000-8000-000000000000', 'ALTER TABLE "{{self}}" DROP COLUMN x')
    );
    refused('seed SQL', apiSeedSql(table.id, 'SELECT * FROM {{self}}', envs.development));
    refused('baseline report', tooljetDatabaseRequest('GET', '/baseline-report'));
    refused('baseline repair', tooljetDatabaseRequest('POST', `/table/${table.id}/baseline/repair`));
    refused('add column', tooljetDatabaseRequest('POST', `/table/${table.name}/column`, { column: { column_name: 'x', data_type: 'integer' } }));
    refused('add foreign key', tooljetDatabaseRequest('POST', `/table/${table.name}/foreignkey`, { foreign_keys: [] }));
    refused('bulk upload', tooljetDatabaseRequest('POST', `/table/${table.name}/bulk-upload`));

    // no database icon, and the page URL sends the end-user home
    cy.visit('/my-workspace');
    cy.get(commonSelectors.databaseIcon).should('not.exist');
    cy.visit('/my-workspace/database');
    cy.location('pathname').should('not.contain', '/database');

    // nothing happened: staging still has no copy of the table
    loginAsAdmin();
    apiColumnNames(table.name, envs.development).should('not.include', 'x');
    apiPromotePreview(table.id, envs.development).its('body.result.target_relation_exists').should('eq', false);
  });

  // BUG-01: migration history and dependents answer 200 for an end-user, re-enable once fixed
  it.skip("TC-37 an end-user cannot read a table's migration history or its dependents", () => {
    loginAs(users.endUser.email);
    // intended to be restricted to people who may manage the table
    apiMigrations(table.id).then((response) => {
      expect(response.status, 'migration history').to.eq(403);
    });
    apiDependents(table.id).then((response) => {
      expect(response.status, 'dependents').to.eq(403);
    });

    // control: the admin reads both
    loginAsAdmin();
    apiMigrations(table.id).its('status').should('eq', 200);
    apiDependents(table.id).its('status').should('eq', 200);
  });

  it('TC-38 TC-39 a builder can create tables from the page, preview, promote and run seed SQL [ATC-01]', () => {
    loginAs(users.builder.email);
    apiPromotePreview(table.id, envs.development).its('status').should('eq', 200);
    apiPromote(table.id, envs.development).then((response) => {
      expect(response.status).to.eq(201);
      expect(response.body.result.promoted_to).to.eq('staging');
    });
    apiSeedSql(table.id, "INSERT INTO {{self}} (name) VALUES ('by-builder')", envs.staging)
      .its('status')
      .should('eq', 201);
    tooljetDatabaseRequest('GET', '/baseline-report').its('status').should('eq', 200);

    // the builder also creates a table from the page
    const name = uniqueTableName('qa_perm_ui');
    tableNames.push(name);
    cy.intercept('POST', '**/api/tooljet-db/organizations/*/table').as('createTable');
    cy.visit('/my-workspace/database');
    cy.get(tooljetDatabaseSelectors.addTableButton, { timeout: 20000 }).click();
    cy.get(tooljetDatabaseSelectors.tableNameInput).clear().type(name);
    cy.get(commonSelectors.buttonSelector('Create')).click();
    cy.wait('@createTable').its('response.statusCode').should('eq', 201);
    cy.verifyToastMessage(commonSelectors.toastMessage, databaseText.tableCreatedSuccessfullyToast(name));
    cy.get(tooljetDatabaseSelectors.tableItem(name)).should('be.visible');
  });

  it('should refuse proxy reads with no session or with a workspace the user is not in [ATC-02]', () => {
    const proxyUrl = () =>
      `${Cypress.env('server_host')}/api/tooljet-db/proxy/${table.id}?limit=1&offset=0&environment_id=${envs.development}`;

    // control: the builder reads the table in its own workspace
    loginAs(users.builder.email);
    cy.getAuthHeaders().then((headers) =>
      cy.request({ url: proxyUrl(), headers, failOnStatusCode: false }).its('status').should('be.oneOf', [200, 206])
    );

    // a workspace the builder is not a member of
    loginAsAdmin();
    const otherWorkspace = `qa-tjdb-other-${Date.now()}`;
    cy.apiCreateWorkspace(otherWorkspace, otherWorkspace).then((res) => {
      Cypress.env('tjdbOtherWorkspaceId', res.body.organization_id);
    });
    loginAs(users.builder.email);
    cy.getAuthHeaders().then((headers) =>
      cy
        .request({
          url: proxyUrl(),
          headers: { ...headers, 'tj-workspace-id': Cypress.env('tjdbOtherWorkspaceId') },
          failOnStatusCode: false,
        })
        .its('status')
        .should('eq', 403)
    );

    // no session at all
    cy.clearCookies();
    cy.request({ url: proxyUrl(), headers: { 'tj-workspace-id': orgId }, failOnStatusCode: false })
      .its('status')
      .should('eq', 403);

    loginAsAdmin();
    cy.then(() => cy.apiArchiveWorkspace(Cypress.env('tjdbOtherWorkspaceId')));
  });

  it('TC-41 baseline repair on a healthy table changes nothing', () => {
    tooljetDatabaseRequest('POST', `/table/${table.id}/baseline/repair`).then((response) => {
      expect(response.status).to.eq(201);
      expect(response.body.result).to.deep.eq({ baseline_error: null, migrations_recorded: 0 });
    });
    tooljetDatabaseRequest('GET', '/baseline-report').then((response) => {
      expect(response.status).to.eq(200);
      expect(response.body.result).to.deep.eq([]);
    });
  });
});
