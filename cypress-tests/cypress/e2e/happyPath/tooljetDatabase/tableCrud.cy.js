import { tooljetDatabaseSelectors } from 'Selectors/tooljetDatabase/tooljetDatabase';
import { commonSelectors } from 'Selectors/common';
import { databaseText } from 'Texts/marketplace/database';
import {
  plainColumn,
  uniqueTableName,
  apiCreateTable,
  apiViewTable,
  apiDropTables,
  getEnvironmentIds,
} from 'Support/utils/tooljetDatabase/tooljetDatabaseApi';
import { hideQueryDevtools } from 'Support/utils/platform/itemsDashboard';

describe('ToolJet Database - table create, rename and delete', () => {
  let envs;
  let tableNames = [];

  const trackedName = (prefix) => {
    const name = uniqueTableName(prefix);
    tableNames.push(name);
    return name;
  };

  const openDatabase = () => {
    cy.visit('/my-workspace/database');
    cy.get(tooljetDatabaseSelectors.addTableButton, { timeout: 20000 }).should('be.visible');
  };

  const openTableMenu = (name, optionSelector) => {
    // the edit drawer builds its schema from the loaded table, so select it and wait for the grid first
    cy.get(tooljetDatabaseSelectors.tableItem(name)).scrollIntoView().click();
    cy.get(tooljetDatabaseSelectors.columnHeader('id')).should('be.visible');
    // the kebab only shows while the row is hovered or focused (CSS), so the click is forced
    cy.get(tooljetDatabaseSelectors.tableItem(name)).trigger('mouseover');
    cy.get(tooljetDatabaseSelectors.tableItem(name)).find(tooljetDatabaseSelectors.tableKebabIcon).click({ force: true });
    cy.get(optionSelector).click();
  };

  beforeEach(() => {
    tableNames = [];
    // the dev build's query devtools badge sits over the drawer's Create button
    hideQueryDevtools();
    cy.apiLogin();
    cy.skipWalkthrough();
    getEnvironmentIds().then((ids) => {
      envs = ids;
    });
  });

  afterEach(() => {
    apiDropTables(tableNames);
  });

  it('creates a table from the UI and shows it in the table list with an id column', () => {
    const name = trackedName('qa_crud_new');
    openDatabase();

    cy.get(tooljetDatabaseSelectors.addTableButton).click();
    cy.get(tooljetDatabaseSelectors.tableNameInput).clear().type(name);
    cy.get(commonSelectors.buttonSelector('Create')).click();

    cy.verifyToastMessage(commonSelectors.toastMessage, databaseText.tableCreatedSuccessfullyToast(name));
    cy.get(tooljetDatabaseSelectors.tableItem(name)).should('be.visible');

    cy.get(tooljetDatabaseSelectors.tableName(name)).click();
    cy.get(tooljetDatabaseSelectors.columnHeader('id')).should('be.visible');
    cy.get(tooljetDatabaseSelectors.tableArea).should('contain.text', databaseText.emptyTableTitle);
    cy.get(tooljetDatabaseSelectors.totalRecords).should('contain.text', '0 records');
    apiViewTable(name, envs.development).its('status').should('eq', 200);
  });

  it('renames a table from the table menu', () => {
    const name = trackedName('qa_crud_old');
    const renamed = trackedName('qa_crud_ren');
    apiCreateTable(name, [plainColumn('name')]);

    openDatabase();
    openTableMenu(name, tooljetDatabaseSelectors.renameTableOption);
    // typing before the drawer has filled in the current name gets overwritten
    cy.get(tooljetDatabaseSelectors.tableNameInput).should('have.value', name);
    cy.get(tooljetDatabaseSelectors.tableNameInput).clear().type(renamed);
    cy.get(commonSelectors.buttonSelector('Save changes')).click();

    // a rename is a schema change and needs a migration confirmation
    cy.get(tooljetDatabaseSelectors.migrationModal).should('be.visible');
    cy.get(tooljetDatabaseSelectors.migrationRun).click();
    cy.get(tooljetDatabaseSelectors.migrationModal).should('not.exist');

    cy.get(tooljetDatabaseSelectors.tableItem(renamed), { timeout: 20000 }).should('be.visible');
    cy.get(tooljetDatabaseSelectors.tableItem(name)).should('not.exist');
    apiViewTable(renamed, envs.development).its('status').should('eq', 200);
  });

  it('deletes a table from the table menu', () => {
    const name = trackedName('qa_crud_del');
    apiCreateTable(name, [plainColumn('name')]);

    openDatabase();
    openTableMenu(name, tooljetDatabaseSelectors.deleteTableOption);
    cy.get(tooljetDatabaseSelectors.deleteTableModal).should('be.visible');
    cy.get(tooljetDatabaseSelectors.deleteTableConfirm).click();

    cy.verifyToastMessage(commonSelectors.toastMessage, databaseText.tableDeletedSuccessfullyToast(name));
    cy.get(tooljetDatabaseSelectors.tableItem(name)).should('not.exist');
    apiViewTable(name, envs.development).its('status').should('eq', 404);
  });

  it('rejects a duplicate table name', () => {
    const name = trackedName('qa_crud_dup');
    apiCreateTable(name, [plainColumn('name')]);

    openDatabase();
    const createRequests = [];
    cy.intercept('POST', '**/api/tooljet-db/organizations/*/table', (req) => {
      createRequests.push(req);
    });
    cy.get(tooljetDatabaseSelectors.addTableButton).click();
    cy.get(tooljetDatabaseSelectors.tableNameInput).clear().type(name);

    // the drawer checks the name against the table list and refuses it before anything is sent
    cy.get(tooljetDatabaseSelectors.tableNameInput).should('have.attr', 'aria-invalid', 'true');
    cy.get(tooljetDatabaseSelectors.tableNameError).should('be.visible').and('contain.text', databaseText.tableNameTakenError);
    cy.get(commonSelectors.buttonSelector('Create')).should('be.disabled');
    cy.then(() => expect(createRequests, 'create table requests').to.have.length(0));
    apiViewTable(name, envs.development).its('status').should('eq', 200);
  });
});
