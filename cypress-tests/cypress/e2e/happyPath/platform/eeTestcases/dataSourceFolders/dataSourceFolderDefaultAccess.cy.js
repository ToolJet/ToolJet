import { dataSourceFolderSelectors as dsFolder } from 'Selectors/platform/dataSourceFolders';
import {
  openDataSourcesList,
  uiCreateDataSourceFolder,
  uiDeleteDataSourceFolder,
  uiEnsureFolderExpanded,
  uiRenameDataSourceFolder,
  uiVerifyDataSourceFolderExists,
  uiVerifyFolderEmpty,
} from 'Support/utils/platform/dataSourceFolders';
import { itemsDashboardSelector, searchDashboard } from 'Support/utils/platform/itemsDashboard';

describe('Data Source Folders — Default Role Access', () => {
  let workspaceId, testId, wsName, wsSlug;

  afterEach(() => {
    cy.apiLogin();
    cy.then(() => cy.apiArchiveWorkspace(workspaceId));
  });

  beforeEach(() => {
    testId = Date.now();
    wsName = `ds-folder-role-${testId}`;
    wsSlug = wsName;

    cy.apiLogin();
    cy.apiCreateWorkspace(wsName, wsSlug).then((res) => {
      workspaceId = res.body.organization_id;
      Cypress.env('workspaceId', workspaceId);
      Cypress.env('workspaceSlug', wsSlug);
    });
  });

  const verifyFolderCreateRenameDelete = (folderName) => {
    const renamedFolderName = `${folderName} Renamed`;

    openDataSourcesList();
    cy.get(dsFolder.createFolderIcon).should('be.visible');
    uiCreateDataSourceFolder(folderName);
    uiVerifyDataSourceFolderExists(folderName);

    uiRenameDataSourceFolder(folderName, renamedFolderName);
    uiVerifyDataSourceFolderExists(renamedFolderName);
    uiVerifyDataSourceFolderExists(folderName, false);

    uiDeleteDataSourceFolder(renamedFolderName);
    uiVerifyDataSourceFolderExists(renamedFolderName, false);
  };

  it('admin and builder can create, rename and delete a data source folder by default', () => {
    openDataSourcesList();
    cy.get(dsFolder.createFolderIcon).should('be.visible');
    cy.get(itemsDashboardSelector.anyExpandToggle).should('not.exist');

    const adminEmail = `ds-folder-admin-${testId}@example.com`;
    cy.apiFullUserOnboarding('QA', adminEmail, 'admin', 'password', wsName);
    verifyFolderCreateRenameDelete(`Admin DS Folder ${testId}`);

    const builderEmail = `ds-folder-builder-${testId}@example.com`;
    cy.apiFullUserOnboarding('QA', builderEmail, 'builder', 'password', wsName);
    verifyFolderCreateRenameDelete(`Builder DS Folder ${testId}`);
  });

  it('removing a data source from a folder, then deleting the folder, leaves every data source intact', () => {
    const folderName = `Survivor Folder ${testId}`;
    const removedName = `ds-removed-${testId}`;
    const deletedName = `ds-deleted-${testId}`;
    const keptName = `ds-kept-${testId}`;

    cy.apiCreateGlobalDataSource(removedName).then((removedId) => {
      cy.apiCreateGlobalDataSource(deletedName).then((deletedId) => {
        cy.apiCreateGlobalDataSource(keptName).then((keptId) => {
          cy.apiCreateDataSourceFolder(folderName).then((folder) => {
            cy.apiAddDataSourceToFolder(removedId, folder.id);
            cy.apiAddDataSourceToFolder(deletedId, folder.id);
            cy.apiAddDataSourceToFolder(keptId, folder.id);

            openDataSourcesList();
            uiVerifyDataSourceFolderExists(folderName);
            cy.apiGetDataSourceIdsInFolder(folder.id).then((ids) => {
              expect(ids, 'all three data sources start in the folder').to.have.length(3);
            });

            cy.apiRemoveDataSourceFromFolder(removedId, folder.id).then((response) => {
              expect(response.status).to.equal(200);
            });
            cy.apiGetDataSourceIdsInFolder(folder.id).then((ids) => {
              expect(ids, 'the removed data source left the folder').to.not.include(removedId);
              expect(ids).to.have.length(2);
            });
            openDataSourcesList();
            cy.get(dsFolder.dataSourceRow(removedName)).should('be.visible');

            cy.apiDeleteDataSource(deletedName);
            cy.apiGetDataSourceIdsInFolder(folder.id).then((ids) => {
              expect(ids, 'the deleted data source left no membership row').to.deep.equal([keptId]);
            });

            openDataSourcesList();
            uiDeleteDataSourceFolder(folderName);
            uiVerifyDataSourceFolderExists(folderName, false);

            cy.get(dsFolder.dataSourceRow(keptName)).should('be.visible');
            cy.get(dsFolder.dataSourceRow(removedName)).should('be.visible');
          });
        });
      });
    });
  });

  it('search reaches data sources inside collapsed folders and shows which folder holds them', () => {
    const folderName = `Searchable Folder ${testId}`;
    const unmatchedFolderName = `Untouched Folder ${testId}`;
    const folderedDataSource = `ds-inside-${testId}`;
    const strayDataSource = `ds-stray-${testId}`;

    cy.apiCreateGlobalDataSource(folderedDataSource).then((folderedId) => {
      cy.apiCreateGlobalDataSource(strayDataSource);
      cy.apiCreateDataSourceFolder(unmatchedFolderName);
      cy.apiCreateDataSourceFolder(folderName).then((folder) => {
        cy.apiAddDataSourceToFolder(folderedId, folder.id);

        openDataSourcesList();

        searchDashboard(folderedDataSource);

        cy.get(dsFolder.dataSourceRow(strayDataSource)).should('not.exist');
        // A match inside a folder is listed on its own, tagged with the folder's name.
        cy.get(dsFolder.dataSourceRow(folderedDataSource)).should('be.visible').and('contain.text', folderName);
        uiVerifyDataSourceFolderExists(unmatchedFolderName, false);
      });
    });
  });

  it('search matches folder names, showing a matched folder with all of its data sources', () => {
    const folderName = `Ledger Folder ${testId}`;
    const folderedDataSource = `ds-ledgered-${testId}`;
    const strayDataSource = `ds-loose-${testId}`;

    cy.apiCreateGlobalDataSource(folderedDataSource).then((folderedId) => {
      cy.apiCreateGlobalDataSource(strayDataSource);
      cy.apiCreateDataSourceFolder(folderName).then((folder) => {
        cy.apiAddDataSourceToFolder(folderedId, folder.id);

        openDataSourcesList();

        // Matches the folder's name only — no data source name contains "Ledger Folder".
        searchDashboard(folderName);

        cy.get(dsFolder.dataSourceRow(strayDataSource)).should('not.exist');
        uiVerifyDataSourceFolderExists(folderName);
        uiEnsureFolderExpanded(folderName);
        cy.get(dsFolder.dataSourceRow(folderedDataSource)).should('be.visible');
      });
    });
  });

  it('folders are listed newest first, an empty folder shows its empty state, and a deleted name can be reused', () => {
    const names = [`beta ${testId}`, `Alpha ${testId}`, `charlie ${testId}`];
    names.forEach((name) => cy.apiCreateDataSourceFolder(name));

    openDataSourcesList();

    cy.get(itemsDashboardSelector.anyExpandToggle).then(($toggles) => {
      const shown = [...$toggles].map((el) => el.closest(itemsDashboardSelector.anyRow).innerText.split('\n')[0].trim());
      // The list has no Sort menu yet; the default order is the most recent first.
      expect(shown).to.deep.equal([`charlie ${testId}`, `Alpha ${testId}`, `beta ${testId}`]);
    });

    cy.apiGetDataSourceFolderId(`beta ${testId}`).then((firstId) => {
      uiVerifyFolderEmpty(`beta ${testId}`);

      uiDeleteDataSourceFolder(`beta ${testId}`);
      uiVerifyDataSourceFolderExists(`beta ${testId}`, false);
      uiCreateDataSourceFolder(`beta ${testId}`);

      cy.apiGetDataSourceFolderId(`beta ${testId}`).then((secondId) => {
        expect(secondId, 're-created folder is a new folder').to.not.equal(firstId);
        uiVerifyFolderEmpty(`beta ${testId}`);
      });
    });
  });
});

