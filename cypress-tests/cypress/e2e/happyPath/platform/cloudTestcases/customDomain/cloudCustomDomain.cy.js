import { fake } from "Fixtures/fake";
import { commonSelectors } from "Selectors/common";
import {
  cloudSettingsSelectors,
  customDomainSelectors,
} from "Selectors/platform/cloudSettings";
import { cloudSettingsText, customDomainText } from "Texts/platform/cloudSettings";

describe("Cloud Custom Domain — Workspace Settings", { retries: 0 }, () => {
  let workspaceId;

  const uniqueDomain = (prefix) => `${prefix}-${Date.now()}.tooljet-cypress.com`;

  let adminEmail;
  let workspaceSlug;

  const signupWithPlan = (plan) => {
    const email = `cloud-cd-${Date.now()}@tooljet.test`;
    adminEmail = email;
    cy.apiCloudSignup({ email, name: fake.firstName }).then((signup) => {
      workspaceId = signup.workspaceId;
      workspaceSlug = signup.workspaceSlug;
      if (plan !== "trial") cy.apiSetCloudPlan(plan, { workspaceId });
    });
  };

  const openCustomDomainPage = () => {
    cy.visit(`/${workspaceId}/settings/custom-domain`);
    cy.get(cloudSettingsSelectors.cardTitle).verifyVisibleElement(
      "have.text",
      customDomainText.pageTitle
    );
  };

  const customDomainRequest = (method, path = "", options = {}) =>
    cy.getAuthHeaders().then((headers) =>
      cy.request({
        method,
        url: `${Cypress.env("server_host")}/api/custom-domains${path}`,
        headers: { ...headers, ...options.headers },
        body: options.body,
        failOnStatusCode: false,
      })
    );

  const resolveDomain = (domain) =>
    cy.request({
      method: "GET",
      url: `${Cypress.env("server_host")}/api/custom-domains/resolve?domain=${encodeURIComponent(domain)}`,
      failOnStatusCode: false,
    });

  const expectNoDomain = (response) =>
    expect(Cypress._.isEmpty(response.body), "no custom domain").to.equal(true);

  const listWorkspaces = () =>
    cy.getAuthHeaders().then((headers) =>
      cy
        .request({
          method: "GET",
          url: `${Cypress.env("server_host")}/api/organizations`,
          headers,
        })
        .its("body.organizations")
    );

  context("on the basic plan", () => {
    beforeEach(() => signupWithPlan("basic"));

    it("should show the paid feature pill and lock the form on basic", () => {
      openCustomDomainPage();

      cy.get(cloudSettingsSelectors.paidFeatureButton).verifyVisibleElement(
        "have.text",
        cloudSettingsText.paidFeature
      );
      cy.get(customDomainSelectors.domainInput).should("be.disabled");
      cy.get(customDomainSelectors.saveButton).should("be.disabled");
    });
  });

  context("on the trial plan", () => {
    beforeEach(() => {
      signupWithPlan("trial");
      cy.then(() => cy.waitForCloudPlan("trial", workspaceId));
    });

    it("should show the paid feature pill but keep the form editable on trial", () => {
      openCustomDomainPage();

      cy.get(cloudSettingsSelectors.paidFeatureButton).verifyVisibleElement(
        "have.text",
        cloudSettingsText.paidFeature
      );
      cy.get(customDomainSelectors.domainInput).should("be.enabled");
    });
  });

  context("on the Team plan", () => {
    beforeEach(() => signupWithPlan("team"));

    it("should enable the custom domain form on the Team plan", () => {
      openCustomDomainPage();

      cy.get(cloudSettingsSelectors.paidFeatureButton).should("not.exist");
      cy.get(customDomainSelectors.domainInput).should("be.enabled");
    });

    it("should block a builder from the custom domain page and admin APIs", () => {
      const builderEmail = `cloud-cd-builder-${Date.now()}@tooljet.test`;
      cy.apiFullUserOnboarding(fake.firstName, builderEmail, "builder");
      cy.apiLogin(builderEmail, "password", workspaceId);

      cy.visit(`/${workspaceId}/settings/custom-domain`);
      cy.url().should("not.include", "/settings");
      cy.get(customDomainSelectors.domainInput).should("not.exist");

      customDomainRequest("POST", "", { body: { domain: uniqueDomain("builder") } })
        .its("status")
        .should("equal", 403);
      customDomainRequest("POST", "/verify").its("status").should("equal", 403);
      customDomainRequest("GET", "/status").its("status").should("equal", 403);
      customDomainRequest("DELETE").its("status").should("equal", 403);
    });

    it("should show the custom domain page elements", () => {
      openCustomDomainPage();

      cy.get(customDomainSelectors.domainLabel).verifyVisibleElement(
        "have.text",
        customDomainText.domainLabel
      );
      cy.get(customDomainSelectors.domainInput)
        .should("be.visible")
        .and("have.attr", "placeholder", customDomainText.domainPlaceholder);
      cy.get(customDomainSelectors.domainHelper).verifyVisibleElement(
        "have.text",
        customDomainText.domainHelper
      );
      cy.get(customDomainSelectors.workspaceUrlLabel).verifyVisibleElement(
        "have.text",
        customDomainText.workspaceUrlLabel
      );
      cy.location("origin").then((origin) => {
        cy.get(customDomainSelectors.workspaceUrl).verifyVisibleElement(
          "have.text",
          `${origin}/login/${workspaceId}`
        );
      });
      cy.get(customDomainSelectors.workspaceUrlCopyButton).verifyVisibleElement(
        "contain.text",
        customDomainText.copyButton
      );
      cy.get(customDomainSelectors.workspaceUrlHelper).verifyVisibleElement(
        "have.text",
        customDomainText.workspaceUrlHelper
      );
      cy.get(customDomainSelectors.readDocumentationLink)
        .should("be.visible")
        .and("have.text", customDomainText.readDocumentation)
        .and("have.attr", "target", "_blank")
        .and("have.attr", "href")
        .and("include", "docs.tooljet.com");
      cy.get(customDomainSelectors.testConnectionButton)
        .should("be.visible")
        .and("contain.text", customDomainText.testConnection)
        .and("be.disabled");
      cy.get(customDomainSelectors.cancelButton).verifyVisibleElement(
        "have.text",
        customDomainText.cancelButton
      );
      cy.get(customDomainSelectors.saveButton)
        .should("be.visible")
        .and("contain.text", customDomainText.saveButton)
        .and("be.disabled");
    });

    it("should reject an invalid domain and discard changes on cancel", () => {
      openCustomDomainPage();

      cy.clearAndType(customDomainSelectors.domainInput, "https://not a domain");
      cy.get(customDomainSelectors.saveButton).should("be.enabled").click();
      cy.verifyToastMessage(
        commonSelectors.toastMessage,
        customDomainText.invalidDomainToast
      );
      customDomainRequest("GET").then(expectNoDomain);

      const draftDomain = uniqueDomain("draft");
      cy.clearAndType(customDomainSelectors.domainInput, draftDomain);
      cy.get(customDomainSelectors.cancelButton).click();
      cy.verifyToastMessage(
        commonSelectors.toastMessage,
        customDomainText.changesDiscardedToast
      );
      cy.get(customDomainSelectors.domainInput).should("not.have.value", draftDomain);
      cy.get(customDomainSelectors.saveButton).should("be.disabled");
    });

    it("should show a seeded pending domain and fail its connection test", () => {
      const domain = uniqueDomain("pending");
      cy.apiSeedCustomDomain({ workspaceId, domain, status: "pending_verification" });

      customDomainRequest("GET").its("body").should("include", {
        domain,
        status: "pending_verification",
      });
      resolveDomain(domain).its("status").should("equal", 404);

      openCustomDomainPage();
      cy.get(customDomainSelectors.domainInput).should("have.value", domain);
      cy.get(customDomainSelectors.workspaceUrl).verifyVisibleElement(
        "have.text",
        `https://${domain}/login/${workspaceId}`
      );
      // Seeded rows have no Cloudflare hostname, so verify stops before calling Cloudflare
      cy.get(customDomainSelectors.testConnectionButton).should("be.enabled").click();
      cy.verifyToastMessage(
        commonSelectors.toastMessage,
        customDomainText.notRegisteredWithProviderToast
      );
      cy.get(customDomainSelectors.testConnectionButton).should(
        "contain.text",
        customDomainText.couldNotConnect
      );
    });

    it("should resolve an active domain to its workspace without auth", () => {
      const domain = uniqueDomain("active");
      cy.apiSeedCustomDomain({ workspaceId, domain, status: "active" });

      resolveDomain(domain).then((response) => {
        expect(response.status).to.equal(200);
        expect(response.body.organizationId).to.equal(workspaceId);
      });
      resolveDomain(domain.toUpperCase())
        .its("body.organizationId")
        .should("equal", workspaceId);

      listWorkspaces().then((organizations) => {
        const workspace = organizations.find((org) => org.id === workspaceId);
        expect(workspace.custom_domain).to.equal(domain);
      });
    });

    it("should remove a seeded domain from the settings page", () => {
      const domain = uniqueDomain("remove");
      cy.apiSeedCustomDomain({ workspaceId, domain, status: "active" });
      resolveDomain(domain).its("status").should("equal", 200);

      openCustomDomainPage();
      cy.get(customDomainSelectors.domainInput).should("have.value", domain);
      cy.get(customDomainSelectors.domainInput).clear();
      cy.get(customDomainSelectors.saveButton).should("be.enabled").click();
      cy.verifyToastMessage(commonSelectors.toastMessage, customDomainText.removedToast);

      customDomainRequest("GET").then(expectNoDomain);
      resolveDomain(domain).its("status").should("equal", 404);
    });

    it("should keep a workspace domain out of other workspaces in both directions [ATC-110]", () => {
      const domain = uniqueDomain("isolated");
      const otherDomain = uniqueDomain("isolated-b");
      const otherEmail = `cloud-cd-b-${Date.now()}@tooljet.test`;
      cy.apiSeedCustomDomain({ workspaceId, domain, status: "active" });

      cy.clearCookies();
      cy.apiCloudSignup({ email: otherEmail, name: fake.firstName }).then(({ workspaceId: otherWorkspaceId }) => {
        cy.apiSetCloudPlan("team", { workspaceId: otherWorkspaceId });
        cy.apiSeedCustomDomain({ workspaceId: otherWorkspaceId, domain: otherDomain, status: "active" });

        // The other admin sees nothing of this workspace's domain and cannot act on it.
        customDomainRequest("GET").its("body").should("include", { domain: otherDomain });
        listWorkspaces().then((organizations) => {
          expect(JSON.stringify(organizations), "other admin's workspace list").to.not.contain(domain);
        });
        const asWorkspace = { headers: { "Tj-Workspace-Id": workspaceId } };
        customDomainRequest("POST", "/verify", asWorkspace).its("status").should("be.oneOf", [401, 403]);
        customDomainRequest("DELETE", "", asWorkspace).its("status").should("be.oneOf", [401, 403]);
        resolveDomain(domain).its("body.organizationId").should("equal", workspaceId);

        // And the reverse.
        cy.clearCookies();
        cy.apiLogin(adminEmail, "password", workspaceId);
        customDomainRequest("GET").its("body").should("include", { domain });
        listWorkspaces().then((organizations) => {
          expect(JSON.stringify(organizations), "this admin's workspace list").to.not.contain(otherDomain);
        });
        const asOther = { headers: { "Tj-Workspace-Id": otherWorkspaceId } };
        customDomainRequest("POST", "/verify", asOther).its("status").should("be.oneOf", [401, 403]);
        customDomainRequest("DELETE", "", asOther).its("status").should("be.oneOf", [401, 403]);
        resolveDomain(otherDomain).its("body.organizationId").should("equal", otherWorkspaceId);
      });
    });

    it("should keep the custom domain and white-labelled login page after the workspace slug changes [ATC-133]", () => {
      const domain = uniqueDomain("slug");
      const newSlug = `cloud-cd-renamed-${Date.now()}`;
      const pageTitle = `Cloud CD WL ${Date.now()}`;
      cy.apiSeedCustomDomain({ workspaceId, domain, status: "active" });
      cy.apiUpdateWhiteLabeling({ white_label_text: pageTitle }, workspaceId);

      cy.getAuthHeaders().then((headers) =>
        cy
          .request({
            method: "PATCH",
            url: `${Cypress.env("server_host")}/api/organizations`,
            headers,
            body: { slug: newSlug },
          })
          .its("status")
          .should("be.oneOf", [200, 204])
      );
      listWorkspaces().then((organizations) => {
        expect(organizations.find((org) => org.id === workspaceId).slug).to.equal(newSlug);
      });

      resolveDomain(domain).then((response) => {
        expect(response.status).to.equal(200);
        expect(response.body.organizationId).to.equal(workspaceId);
      });

      cy.clearCookies();
      cy.visit(`/login/${newSlug}`);
      cy.title().should("contain", pageTitle);

      cy.then(() => {
        cy.visit(`/login/${workspaceSlug}`, { failOnStatusCode: false });
        cy.location("pathname").then((pathname) => cy.log(`old slug lands on ${pathname}`));
        cy.title().then((title) => cy.log(`old slug page title: ${title}`));
      });
    });
  });
});
