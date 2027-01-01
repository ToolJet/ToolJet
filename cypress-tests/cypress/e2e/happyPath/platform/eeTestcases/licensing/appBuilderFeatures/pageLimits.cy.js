import { fake } from "Fixtures/fake";
import {
  addNavGroupButton,
  apiCreateLicenseTestApp,
  apiCreatePage,
  apiGetEditorApp,
  openAddPageMenu,
  openEditorPagesPanel,
  switchLicense,
  verifyHoverTooltip,
} from "Support/utils/platform/appBuilderLicense";

// Pages per app (app.pages.count → appPagesLimit) and page groups per app
// (app.pages.groupCount → appPageGroupsLimit). The server checks the count after the
// insert and rolls it back with HTTP 451. An expired license uses the Free plan limit of 20.
describe("App Builder license: page and page-group limits", () => {
  const PAGE_LIMIT_MESSAGE = "You have reached your limit for number of pages.";
  const GROUP_LIMIT_MESSAGE = "You have reached your limit for number of page groups.";
  const PAGE_LIMIT_TOOLTIP = "You've reached your page limit. Upgrade your plan to create more pages.";
  const GROUP_LIMIT_TOOLTIP =
    "You've reached your page group limit. Upgrade your plan to create more page groups.";
  let app;

  const createPages = (count, prefix, startIndex = 1) => {
    for (let i = 0; i < count; i++) {
      apiCreatePage(app, { name: `${prefix} ${i + 1}`, index: startIndex + i }).then((res) => {
        expect(res.status, `create ${prefix} ${i + 1}`).to.eq(201);
      });
    }
  };

  beforeEach(() => {
    cy.apiLogin();
    switchLicense("valid");
    apiCreateLicenseTestApp(`${fake.companyName}-page-limits`).then((created) => {
      app = created;
    });
  });

  afterEach(() => {
    cy.apiLogin();
    switchLicense("valid");
    cy.apiDeleteApp(app.appId);
  });

  it("enforces the plan's page limit in the API and the editor", () => {
    switchLicense("pageLimits").then((access) => {
      expect(access.appPagesLimit).to.eq(3);
      expect(access.appPageGroupsLimit).to.eq(2);
    });

    // Home + 2 more = 3 pages, the limit.
    cy.then(() => createPages(2, "Page"));
    apiCreatePage(app, { name: "Page over limit", index: 10 }).then((res) => {
      expect(res.status).to.eq(451);
      expect(res.body.message).to.eq(PAGE_LIMIT_MESSAGE);
    });
    apiGetEditorApp(app.appId).then((res) => {
      expect(res.body.pages, "rejected page rolled back").to.have.length(3);
    });

    openEditorPagesPanel(app);
    cy.get("#add-new-page").should("be.disabled");
    // The tooltip trigger is the disabled button itself.
    verifyHoverTooltip(cy.get("#add-new-page"), PAGE_LIMIT_TOOLTIP);
  });

  it("enforces the plan's page-group limit in the API and the editor", () => {
    switchLicense("pageLimits");

    apiCreatePage(app, { name: "Group 1", index: 1, isPageGroup: true }).its("status").should("eq", 201);
    apiCreatePage(app, { name: "Group 2", index: 2, isPageGroup: true }).its("status").should("eq", 201);
    apiCreatePage(app, { name: "Group 3", index: 3, isPageGroup: true }).then((res) => {
      expect(res.status).to.eq(451);
      expect(res.body.message).to.eq(GROUP_LIMIT_MESSAGE);
    });

    openEditorPagesPanel(app);
    openAddPageMenu();
    addNavGroupButton().should("be.disabled");
    addNavGroupButton().parent().then(($el) => verifyHoverTooltip(cy.wrap($el), GROUP_LIMIT_TOOLTIP));
  });

  it("caps an app at the Free plan's 20 pages once the license expires", () => {
    switchLicense("expired").then((access) => {
      expect(access.appPagesLimit).to.eq(20);
    });

    cy.then(() => createPages(19, "Page"));
    apiCreatePage(app, { name: "Page 21", index: 50 }).then((res) => {
      expect(res.status).to.eq(451);
      expect(res.body.message).to.eq(PAGE_LIMIT_MESSAGE);
    });

    openEditorPagesPanel(app);
    cy.get("#add-new-page").should("be.disabled");
  });

  it("keeps every page of an app that is over the limit, but blocks adding more", () => {
    // 25 pages created on the paid license.
    cy.then(() => createPages(24, "Page"));

    switchLicense("expired");
    apiGetEditorApp(app.appId).then((res) => {
      expect(res.body.pages, "no page is dropped after expiry").to.have.length(25);
    });
    apiCreatePage(app, { name: "One more", index: 60 }).then((res) => {
      expect(res.status).to.eq(451);
    });

    switchLicense("valid");
    apiCreatePage(app, { name: "After renewal", index: 61 }).its("status").should("eq", 201);
    apiGetEditorApp(app.appId).then((res) => {
      expect(res.body.pages).to.have.length(26);
    });
  });
});
