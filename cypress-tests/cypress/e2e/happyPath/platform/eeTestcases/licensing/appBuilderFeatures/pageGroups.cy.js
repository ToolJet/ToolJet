import { fake } from "Fixtures/fake";
import {
  addNavGroupButton,
  apiCreateLicenseTestApp,
  apiCreatePage,
  apiDeletePageGroup,
  apiGetEditorApp,
  apiReorderPages,
  openAddPageMenu,
  openEditorPagesPanel,
  pageNames,
  switchLicense,
  verifyHoverTooltip,
} from "Support/utils/platform/appBuilderLicense";

// Page groups ("nav groups" / page folders) are licensed by
// app.pages.features.addNavGroup → featureAccess.appPagesAddNavGroupEnabled.
// When the license expires the server serves the Free plan terms, where it is off.
describe("App Builder license: page groups (folders)", () => {
  const NAV_GROUP_UPGRADE_TOOLTIP =
    "You don't have access to nav groups. Upgrade your plan to access this feature.";
  let app;
  let groupId;
  let childId;

  const createAppWithFolder = () => {
    cy.apiLogin();
    switchLicense("valid");
    apiCreateLicenseTestApp(`${fake.companyName}-page-groups`).then((created) => {
      app = created;
      apiCreatePage(app, { name: "Folder A", index: 1, isPageGroup: true }).then((res) => {
        expect(res.status, "create page group").to.eq(201);
        groupId = res.pageId;
      });
      apiCreatePage(app, { name: "Child page", index: 2 }).then((res) => {
        expect(res.status, "create child page").to.eq(201);
        childId = res.pageId;
      });
      cy.then(() =>
        apiReorderPages(app, {
          [app.homePageId]: { index: 0 },
          [groupId]: { index: 1 },
          [childId]: { index: 2, pageGroupId: groupId },
        })
      );
    });
  };

  beforeEach(() => {
    createAppWithFolder();
  });

  afterEach(() => {
    cy.apiLogin();
    switchLicense("valid");
    cy.apiDeleteApp(app.appId);
  });

  it("serves page groups and lets builders add them on a paid license", () => {
    switchLicense("valid").then((access) => {
      expect(access.appPagesAddNavGroupEnabled).to.eq(true);
    });

    apiGetEditorApp(app.appId).then((res) => {
      expect(pageNames(res.body)).to.deep.eq(["Home", "Folder A [group]", "Child page"]);
      expect(res.body.pages.find((p) => p.id === childId).pageGroupId).to.eq(groupId);
    });

    openEditorPagesPanel(app);
    cy.get(`.page-group-item[data-page-id='${groupId}']`).should("be.visible").and("contain.text", "Folder A");
    cy.get("[data-cy='pages-name-child-page']").should("exist");
    openAddPageMenu();
    addNavGroupButton().should("be.enabled");
  });

  it("hides existing folders but keeps their pages when the license expires", () => {
    switchLicense("expired").then((access) => {
      expect(access.licenseStatus.isExpired).to.eq(true);
      expect(access.appPagesAddNavGroupEnabled).to.eq(false);
    });

    // The folder row is withheld; the page inside it is served at the top level and still
    // remembers its folder, so nothing is lost.
    apiGetEditorApp(app.appId).then((res) => {
      expect(res.status).to.eq(200);
      expect(pageNames(res.body)).to.deep.eq(["Home", "Child page"]);
      expect(res.body.pages.find((p) => p.id === childId).pageGroupId).to.eq(groupId);
    });

    openEditorPagesPanel(app);
    cy.get(".page-group-item").should("not.exist");
    cy.get("[data-cy='pages-name-child-page']").should("be.visible");
    cy.get("[data-cy='pages-name-home']").should("be.visible");

    openAddPageMenu();
    addNavGroupButton().should("be.disabled");
    addNavGroupButton().parent().then(($wrapper) => verifyHoverTooltip(cy.wrap($wrapper), NAV_GROUP_UPGRADE_TOOLTIP));
  });

  it("blocks folder changes through the API while the license is expired", () => {
    switchLicense("expired");

    // A request to create a folder is accepted, but the folder flag is dropped:
    // it is saved as an ordinary page.
    apiCreatePage(app, { name: "Folder B", index: 3, isPageGroup: true }).then((res) => {
      expect(res.status).to.eq(201);
    });
    apiGetEditorApp(app.appId).then((res) => {
      const folderB = res.body.pages.find((p) => p.name === "Folder B");
      expect(folderB, "Folder B saved").to.exist;
      expect(folderB.isPageGroup).to.eq(false);
    });

    // Deleting the hidden folder is refused.
    apiDeletePageGroup(app, groupId).then((res) => {
      expect(res.status).to.eq(500);
      expect(res.body.message).to.eq("Page not deleted");
    });

    switchLicense("valid");
    apiGetEditorApp(app.appId).then((res) => {
      expect(pageNames(res.body)).to.include("Folder A [group]");
      expect(pageNames(res.body)).to.include("Folder B");
      expect(pageNames(res.body)).not.to.include("Folder B [group]");
    });
  });

  it("treats a paid plan without nav groups the same as an expired license", () => {
    switchLicense("appBuilderFeaturesNotIncluded").then((access) => {
      expect(access.licenseStatus.isExpired).to.eq(false);
      expect(access.licenseStatus.isLicenseValid).to.eq(true);
      expect(access.appPagesAddNavGroupEnabled).to.eq(false);
    });

    apiGetEditorApp(app.appId).then((res) => {
      expect(pageNames(res.body)).to.deep.eq(["Home", "Child page"]);
    });

    openEditorPagesPanel(app);
    cy.get(".page-group-item").should("not.exist");
    openAddPageMenu();
    addNavGroupButton().should("be.disabled");
  });

  it("restores folders and their pages when the license is renewed", () => {
    switchLicense("expired");
    apiGetEditorApp(app.appId).then((res) => {
      expect(pageNames(res.body)).not.to.include("Folder A [group]");
    });

    switchLicense("valid");
    apiGetEditorApp(app.appId).then((res) => {
      expect(pageNames(res.body)).to.deep.eq(["Home", "Folder A [group]", "Child page"]);
      expect(res.body.pages.find((p) => p.id === childId).pageGroupId).to.eq(groupId);
    });

    openEditorPagesPanel(app);
    cy.get(`.page-group-item[data-page-id='${groupId}']`).should("be.visible");
  });
});
