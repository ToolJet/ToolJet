import { tooljetDatabaseSelectors } from 'Selectors/tooljetDatabase/tooljetDatabase';
import { commonSelectors } from 'Selectors/common';
import {
  getEnvironmentIds,
  uniqueTableName,
  plainColumn,
  apiCreateTable,
  apiSeedSql,
  apiSelectRows,
  apiDropTables,
  tooljetDatabaseRequest,
} from 'Support/utils/tooljetDatabase/tooljetDatabaseApi';

const uploadInput = '[data-cy="input-field-bulk-upload"]';
const uploadButton = '[data-cy="upload-data-button"]';
const uploadError = '.file-upload-error'; // no data-cy on the error block

const csvFile = (contents, fileName = 'rows.csv') => ({
  contents: Cypress.Buffer.from(contents),
  fileName,
  mimeType: 'text/csv',
});

describe('ToolJet Database - bulk upload outcomes', () => {
  const data = {};
  let tableNames = [];

  const openTable = (name) => {
    cy.visit('/my-workspace/database');
    cy.get(tooljetDatabaseSelectors.tableName(name), { timeout: 20000 }).click();
  };

  const pickFile = (file) => {
    cy.get(tooljetDatabaseSelectors.addNewDataButton).click();
    cy.get(tooljetDatabaseSelectors.bulkUploadOption).click();
    cy.get(uploadInput).selectFile(file, { force: true });
  };

  const uploadAndWait = () => {
    cy.intercept('POST', '**/api/tooljet-db/organizations/*/table/*/bulk-upload*').as('bulkUpload');
    cy.get(uploadButton).click();
    return cy.wait('@bulkUpload').its('response');
  };

  beforeEach(() => {
    tableNames = [];
    cy.apiLogin();
    cy.skipWalkthrough();
    getEnvironmentIds().then((envs) => {
      data.devEnvId = envs.development;
    });
    data.tableName = uniqueTableName('qa_bulk');
    tableNames.push(data.tableName);
    apiCreateTable(data.tableName, [plainColumn('name')]).then((id) => {
      data.tableId = id;
    });
  });

  afterEach(() => {
    apiDropTables(tableNames);
  });

  it('should refuse a file with a column the table does not have [ATC-01]', () => {
    openTable(data.tableName);
    pickFile(csvFile('name,nickname\nalpha,a\n'));
    uploadAndWait().then((response) => {
      expect(response.statusCode).to.equal(400);
      expect(JSON.stringify(response.body)).to.include('nickname');
      expect(JSON.stringify(response.body)).to.include('not found');
    });
    cy.verifyToastMessage(commonSelectors.toastMessage, 'Upload failed!');
    cy.get(uploadError).should('contain.text', 'nickname');
    cy.then(() => apiSelectRows(data.tableId, data.devEnvId).should('have.length', 0));
  });

  it('should refuse a row without a primary key when the key has no default [ATC-02]', () => {
    const keyedTable = uniqueTableName('qa_bulk_key');
    tableNames.push(keyedTable);
    tooljetDatabaseRequest('POST', '/table', {
      table_name: keyedTable,
      columns: [
        {
          column_name: 'code',
          data_type: 'character varying',
          constraints_type: { is_primary_key: true, is_not_null: true, is_unique: true },
        },
        plainColumn('name'),
      ],
      foreign_keys: [],
    })
      .its('status')
      .should('eq', 201);

    openTable(keyedTable);
    pickFile(csvFile('code,name\n,alpha\n'));
    uploadAndWait().then((response) => {
      expect(response.statusCode).to.be.within(400, 499);
    });
    cy.verifyToastMessage(commonSelectors.toastMessage, 'Upload failed!');
  });

  it('should update rows whose ids already exist [ATC-03]', () => {
    cy.then(() =>
      apiSeedSql(data.tableId, "INSERT INTO {{self}} (name) VALUES ('old-1'), ('old-2')", data.devEnvId)
        .its('status')
        .should('eq', 201)
    );
    openTable(data.tableName);
    pickFile(csvFile('id,name\n1,new-1\n2,new-2\n'));
    uploadAndWait().then((response) => {
      expect(response.statusCode).to.equal(201);
      expect(response.body.result.processed_rows).to.equal(2);
    });
    cy.verifyToastMessage(commonSelectors.toastMessage, '2 rows processed');
    cy.then(() =>
      apiSelectRows(data.tableId, data.devEnvId).then((rows) => {
        expect(rows).to.have.length(2);
        expect(rows.map((row) => row.name).sort()).to.deep.equal(['new-1', 'new-2']);
      })
    );
  });

  it('should block a file over the size limit before sending it [ATC-04]', () => {
    // source: frontend default TOOLJET_DB_BULK_UPLOAD_MAX_CSV_FILE_SIZE_MB = 5
    const overLimit = `name\n${'x'.repeat(5 * 1024 * 1024 + 10)}\n`;
    openTable(data.tableName);
    cy.intercept('POST', '**/api/tooljet-db/organizations/*/table/*/bulk-upload*', cy.spy().as('bulkUploadSpy'));
    pickFile(csvFile(overLimit, 'big.csv'));
    cy.get(uploadError).should('contain.text', 'File size cannot exceed 5mb');
    cy.get(uploadButton).should('be.disabled');
    cy.get('@bulkUploadSpy').should('not.have.been.called');
  });

  it('should refuse a file with more than 1000 rows [ATC-05]', () => {
    const rows = Array.from({ length: 1001 }, (_, i) => `row-${i}`).join('\n');
    openTable(data.tableName);
    pickFile(csvFile(`name\n${rows}\n`));
    uploadAndWait().then((response) => {
      expect(response.statusCode).to.equal(400);
      expect(JSON.stringify(response.body)).to.include('Row count cannot be greater than 1000');
    });
    cy.verifyToastMessage(commonSelectors.toastMessage, 'Upload failed!');
    cy.then(() => apiSelectRows(data.tableId, data.devEnvId).should('have.length', 0));
  });
});
