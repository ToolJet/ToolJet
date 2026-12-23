import { commonSelectors } from 'Selectors/common';
import { dataSourceFolderSelectors as dsFolder } from 'Selectors/platform/dataSourceFolders';
import {
  openDataSourcesList,
  uiEnsureFolderExpanded,
  uiMoveDataSourceToFolder,
  uiOpenMoveDataSourceModal,
  uiRemoveDataSourceFromFolder,
  uiVerifyFolderEmpty,
} from 'Support/utils/platform/dataSourceFolders';
import {
  uiExpectFolderOptions,
  uiOpenBulkMove,
  uiSelectItems,
} from 'Support/utils/platform/folderPermissions';
import {
  itemsDashboardSelector,
  pickDashboardFolder,
  selectDashboardRow,
} from 'Support/utils/platform/itemsDashboard';

describe('Data Source Folders — Moving Data Sources Between Folders', () => {
  let workspaceId, wsName, wsSlug;

  afterEach(() => {
    cy.apiLogin();
    cy.then(() => cy.apiArchiveWorkspace(workspaceId));
  });

  beforeEach(() => {
    wsName = `ds-folder-move-${Date.now()}`;
    wsSlug = wsName;

    cy.apiLogin();
    cy.apiCreateWorkspace(wsName, wsSlug).then((res) => {
      workspaceId = res.body.organization_id;
      Cypress.env('workspaceId', workspaceId);
      Cypress.env('workspaceSlug', wsSlug);
    });
  });

  const expectInsideFolder = (folderName, dataSourceName) => {
    uiEnsureFolderExpanded(folderName);
    cy.get(dsFolder.folderMembers(folderName)).find(dsFolder.dataSourceRow(dataSourceName)).should('be.visible');
    cy.get(dsFolder.strayDataSourceRow(dataSourceName)).should('not.exist');
  };

  const expectUnFoldered = (dataSourceName) => {
    cy.get(dsFolder.strayDataSourceRow(dataSourceName)).should('be.visible');
    cy.get(`${dsFolder.anyFolderMembers} ${dsFolder.dataSourceRow(dataSourceName)}`).should('not.exist');
  };

  const expectRowChecked = (dataSourceName, checked) =>
    cy.get(itemsDashboardSelector.rowCheckbox(dataSourceName)).should('have.attr', 'aria-checked', String(checked));

  it('moves data sources in, across and out of folders — through the row menu, by multi-select and with a refused move', () => {
    const attemptId = Date.now();
    const one = `ds-one-${attemptId}`;
    const two = `ds-two-${attemptId}`;
    const three = `ds-three-${attemptId}`;
    const alpha = `Alpha ${attemptId}`;
    const beta = `Beta ${attemptId}`;
    const ids = {};

    cy.apiCreateGlobalDataSource(one).then((id) => (ids.one = id));
    cy.apiCreateGlobalDataSource(two).then((id) => (ids.two = id));
    cy.apiCreateGlobalDataSource(three).then((id) => (ids.three = id));

    cy.apiCreateDataSourceFolder(alpha).then((alphaFolder) => {
      cy.apiCreateDataSourceFolder(beta).then((betaFolder) => {
        openDataSourcesList();

        [one, two, three].forEach(expectUnFoldered);
        uiVerifyFolderEmpty(alpha);

        uiMoveDataSourceToFolder(one, alpha);
        cy.verifyToastMessage(commonSelectors.toastMessage, `${one} moved to ${alpha}.`);
        cy.apiGetDataSourceIdsInFolder(alphaFolder.id).then((inFolder) => {
          expect(inFolder, 'landed in the first folder').to.deep.equal([ids.one]);
        });
        expectInsideFolder(alpha, one);

        uiMoveDataSourceToFolder(one, beta);
        cy.apiGetDataSourceIdsInFolder(betaFolder.id).then((inFolder) => {
          expect(inFolder, 're-homed into the second folder').to.deep.equal([ids.one]);
        });
        cy.apiGetDataSourceIdsInFolder(alphaFolder.id).then((inFolder) => {
          expect(inFolder, 'the first folder no longer holds it').to.be.empty;
        });
        expectInsideFolder(beta, one);
        uiVerifyFolderEmpty(alpha);

        uiRemoveDataSourceFromFolder(one);
        cy.apiGetDataSourceIdsInFolder(betaFolder.id).then((inFolder) => {
          expect(inFolder, 'removed from the folder').to.be.empty;
        });
        expectUnFoldered(one);

        selectDashboardRow(two);
        cy.get(itemsDashboardSelector.rowCheckbox(two)).click({ force: true });
        expectRowChecked(two, false);
        cy.get(itemsDashboardSelector.selectionBar).should('not.exist');

        [two, three].forEach((name) => selectDashboardRow(name));
        cy.get(itemsDashboardSelector.selectionBarClear).click();
        [two, three].forEach((name) => expectRowChecked(name, false));

        uiSelectItems([two, three], '2 datasources selected');
        uiOpenBulkMove();
        pickDashboardFolder(alpha);
        cy.intercept('POST', '/api/v2/data-sources/bulk-move*').as('bulkMove');
        cy.get(itemsDashboardSelector.bulkMoveButton).should('be.enabled').click();
        cy.wait('@bulkMove').its('response.statusCode').should('be.oneOf', [200, 201]);
        cy.verifyToastMessage(commonSelectors.toastMessage, `2 datasources moved to ${alpha}.`);
        cy.apiGetDataSourceIdsInFolder(alphaFolder.id).then((inFolder) => {
          expect(inFolder, 'both selected data sources moved together').to.have.length(2);
          expect(inFolder).to.include(ids.two);
          expect(inFolder).to.include(ids.three);
        });
        expectInsideFolder(alpha, two);
        expectInsideFolder(alpha, three);

        cy.apiAddDataSourceToFolder(ids.one, betaFolder.id);
        openDataSourcesList();

        uiEnsureFolderExpanded(alpha);
        uiOpenMoveDataSourceModal(two);
        cy.get(dsFolder.folderModalTitle('Move to folder')).should('be.visible').invoke('text').invoke('trim').should('eq', 'Move to folder');
        cy.get(dsFolder.dataSourceToMove).should('be.visible').and('contain.text', two).and('contain.text', alpha);
        cy.get(dsFolder.moveToFolderButton).should('have.text', 'Move to folder').and('be.disabled');
        // the folder it is already in is not offered
        uiExpectFolderOptions({ offered: beta, hidden: alpha });
        pickDashboardFolder(beta);
        cy.get(dsFolder.moveToFolderButton).should('not.be.disabled');
        cy.get(dsFolder.cancelButton).click();
        cy.get(dsFolder.dialog).should('not.exist');

        uiEnsureFolderExpanded(beta);
        uiOpenMoveDataSourceModal(one);
        uiExpectFolderOptions({ offered: alpha, hidden: beta });
        pickDashboardFolder(alpha);
        cy.get(dsFolder.moveToFolderButton).should('not.be.disabled').click();
        cy.verifyToastMessage(commonSelectors.toastMessage, `${one} moved to ${alpha}.`);

        cy.apiGetDataSourceIdsInFolder(alphaFolder.id).then((inFolder) => {
          expect(inFolder, 'the modal move landed it in the destination').to.have.length(3);
          expect(inFolder).to.include(ids.one);
        });
        cy.apiGetDataSourceIdsInFolder(betaFolder.id).then((inFolder) => {
          expect(inFolder, 'and emptied the folder it came from').to.be.empty;
        });
        expectInsideFolder(alpha, one);

        const serverMessage = 'You do not have permission to access this resource';
        cy.intercept('POST', '/api/folder-data-sources*', {
          statusCode: 403,
          body: { statusCode: 403, message: serverMessage },
        }).as('refusedMove');

        uiEnsureFolderExpanded(alpha);
        uiOpenMoveDataSourceModal(three);
        pickDashboardFolder(beta);
        cy.get(dsFolder.moveToFolderButton).click();
        cy.wait('@refusedMove');

        cy.verifyToastMessage(commonSelectors.toastMessage, serverMessage, false);
        cy.get(dsFolder.moveToFolderButton).should('be.visible');
        cy.get(dsFolder.cancelButton).click();

        cy.apiGetDataSourceIdsInFolder(alphaFolder.id).then((inFolder) => {
          expect(inFolder, 'the refused move changed nothing').to.include(ids.three);
        });
        cy.apiGetDataSourceIdsInFolder(betaFolder.id).then((inFolder) => {
          expect(inFolder, 'and nothing reached the target folder').to.be.empty;
        });
      });
    });
  });
});
