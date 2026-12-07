import { fake } from "Fixtures/fake";
import { loginToWorkspace } from "Support/utils/platform/ai";
import {
  plainColumn,
  primaryKeyColumn,
  tooljetDatabaseRequest,
  uniqueTableName,
} from "Support/utils/tooljetDatabase/tooljetDatabaseApi";
import {
  appNamesOf,
  cloneApp,
  createSeedApp,
  exportApp,
  expectStatus,
  importApp,
  listApps,
  addWorkspaceOnPlan,
  signUpOnPlan,
  wsRequest,
} from "Support/utils/platform/workspaceLicence";

const PLANS = ["basic", "team"];
const uniqueName = (prefix) => `${prefix}-${Date.now()}-${Cypress._.random(1000, 9999)}`;

describe("Cloud workspace licence scoping: app export, clone, import and folders (API)", { retries: 0 }, () => {
  PLANS.forEach((plan) => {
    context(`on a ${plan} workspace`, () => {
      let workspaceId;
      let app;

      beforeEach(() => {
        signUpOnPlan(plan).then(({ workspaceId: id }) => {
          workspaceId = id;
          return createSeedApp(id, uniqueName("wsl-app")).then((created) => {
            app = created;
          });
        });
      });

      it(`WSL-01 exports an app without a licence error (${plan})`, () => {
        exportApp(workspaceId, app.id).then((res) => {
          expectStatus(res, "export app", [201]);
          expect(res.body.app, "exported apps").to.have.length(1);
          expect(res.body.tooljet_version, "export carries the server version").to.be.a("string");
        });
      });

      it(`WSL-02 clones an app and lists the copy (${plan})`, () => {
        const cloneName = uniqueName("wsl-clone");
        cloneApp(workspaceId, app.id, cloneName).then((res) => {
          expectStatus(res, "clone app", [201]);
          expect(res.body.success).to.equal(true);
        });
        listApps(workspaceId).then((body) => {
          expect(appNamesOf(body)).to.include(cloneName);
        });
      });

      it(`WSL-09 creates a folder, adds the app to it and lists folders (${plan})`, () => {
        const folderName = uniqueName("wsl-folder");
        wsRequest(workspaceId, "POST", "/folders", { body: { name: folderName, type: "front-end" } }).then((res) => {
          expectStatus(res, "create folder", [201]);
          const folderId = res.body.id;
          wsRequest(workspaceId, "POST", "/folder-apps", { body: { app_id: app.id, folder_id: folderId } }).then(
            (added) => expectStatus(added, "add app to folder", [201])
          );
          wsRequest(workspaceId, "GET", "/folder-apps", { qs: { searchKey: "", type: "front-end" } }).then((listed) => {
            expectStatus(listed, "list folders", [200]);
            const folders = listed.body.folders || [];
            expect(folders.map((f) => f.name)).to.include(folderName);
          });
        });
      });

      it(`WSL-13 reads the app list in this workspace only (${plan})`, () => {
        listApps(workspaceId).then((body) => {
          expect(appNamesOf(body)).to.include(app.name);
        });
      });
    });
  });

  it("WSL-03 imports an app exported from a team workspace into a basic workspace and refuses it at the app limit [ATC-114]", () => {
    let teamId;
    let teamApp;
    let exported;

    signUpOnPlan("team").then(({ workspaceId: id }) => {
      teamId = id;
      return createSeedApp(id, uniqueName("wsl-source")).then((created) => {
        teamApp = created;
      });
    });
    cy.then(() => exportApp(teamId, teamApp.id)).then((res) => {
      expectStatus(res, "export from team", [201]);
      exported = res.body;
    });

    signUpOnPlan("basic").then(({ workspaceId: basicId }) => {
      const importedName = uniqueName("wsl-imported");
      importApp(basicId, exported, importedName).then((res) => {
        expectStatus(res, "import into basic", [201]);
        expect(res.body.success).to.equal(true);
      });
      listApps(basicId).then((body) => {
        expect(appNamesOf(body)).to.include(importedName);
      });

      // Free allows 10 apps per workspace on lts-3.21: fill it, then the next import is refused.
      Cypress._.times(9, (index) => createSeedApp(basicId, uniqueName(`wsl-fill-${index}`)));
      wsRequest(basicId, "GET", "/license/apps/limits").its("body.appsCount").should((appsCount) => {
        expect(appsCount.current).to.equal(appsCount.total);
      });
      importApp(basicId, exported, uniqueName("wsl-over")).then((res) => {
        expect(res.status, "import at the app limit").to.equal(451);
      });
    });
  });

  it("WSL-12 reports each workspace's own plan when one session reads two workspaces", () => {
    let adminEmail;
    let teamId;
    let basicId;

    signUpOnPlan("team").then(({ email, workspaceId }) => {
      adminEmail = email;
      teamId = workspaceId;
      addWorkspaceOnPlan(email, workspaceId, "basic").then((id) => {
        basicId = id;
      });
    });

    cy.then(() => {
      loginToWorkspace(adminEmail, teamId);
      cy.apiGetLicenseAccess(teamId).then((access) => {
        expect(access.licenseStatus?.isLicenseValid, "team workspace licence").to.equal(true);
        expect(access.auditLogs, "team has audit logs").to.equal(true);
      });
      loginToWorkspace(adminEmail, basicId);
      cy.apiGetLicenseAccess(basicId).then((access) => {
        expect(access.auditLogs, "basic has no audit logs").to.not.equal(true);
      });
    });
  });

  it("WSL-14 answers the instance-level health check", () => {
    cy.request({ url: `${Cypress.env("server_host")}/api/health`, failOnStatusCode: false }).then((res) => {
      expectStatus(res, "health", [200]);
    });
  });
});

describe("Cloud workspace licence scoping: versions, data sources, groups and builders (API)", { retries: 0 }, () => {
  const appOf = (workspaceId, appId) =>
    wsRequest(workspaceId, "GET", `/apps/${appId}`).then((res) => expectStatus(res, "read app", [200]).body);

  const promote = (workspaceId, appId, versionId, environmentId) =>
    wsRequest(workspaceId, "PUT", `/v2/apps/${appId}/versions/${versionId}/promote`, {
      body: { currentEnvironmentId: environmentId },
    });

  // Team needs the version in production before release; Free releases from development.
  const promoteToProduction = (workspaceId, appId, versionId, developmentId) =>
    promote(workspaceId, appId, versionId, developmentId).then((toStaging) => {
      expectStatus(toStaging, "promote to staging", [200]);
      return promote(workspaceId, appId, versionId, toStaging.body.editorEnvironment.id).then((toProduction) =>
        expectStatus(toProduction, "promote to production", [200])
      );
    });

  const release = (workspaceId, appId, versionId) =>
    wsRequest(workspaceId, "PUT", `/apps/${appId}/release`, { body: { versionToBeReleased: versionId } }).then(
      (res) => {
        expectStatus(res, "release version", [200]);
        appOf(workspaceId, appId).its("current_version_id").should("equal", versionId);
      }
    );

  PLANS.forEach((plan) => {
    context(`on a ${plan} workspace`, () => {
      let workspaceId;
      let adminEmail;
      let app;

      beforeEach(() => {
        signUpOnPlan(plan).then(({ email, workspaceId: id }) => {
          adminEmail = email;
          workspaceId = id;
          return createSeedApp(id, uniqueName("wsl-ver")).then((created) => {
            app = created;
          });
        });
      });

      it(`should create, release and re-release versions, promoting only on Team (${plan}) [ATC-117]`, () => {
        appOf(workspaceId, app.id).then((body) => {
          const v1 = body.editing_version.id;
          const developmentId = body.editorEnvironment.id;
          cy.apiSaveAppVersion(app.id, v1, "v1");

          if (plan === "basic") {
            promote(workspaceId, app.id, v1, developmentId).then((res) => {
              expect(res.status, "promote on Free").to.be.oneOf([403, 451]);
            });
          } else {
            promoteToProduction(workspaceId, app.id, v1, developmentId);
          }
          release(workspaceId, app.id, v1);

          wsRequest(workspaceId, "POST", `/apps/${app.id}/versions`, {
            body: { versionName: "v2", versionFromId: v1 },
          }).then((created) => {
            expectStatus(created, "create version v2", [200, 201]);
            const v2 = (created.body.version || created.body).id;
            cy.apiSaveAppVersion(app.id, v2, "v2");
            if (plan === "team") promoteToProduction(workspaceId, app.id, v2, developmentId);
            release(workspaceId, app.id, v2);
            release(workspaceId, app.id, v1);
          });
        });
      });

      it(`should update and delete a data source and create a ToolJet database table and a group without a server error (${plan}) [ATC-119]`, () => {
        const dataSourceName = uniqueName("wsl-ds");
        appOf(workspaceId, app.id).then((body) => {
          cy.apiCreateGlobalDataSource(dataSourceName).then((dataSourceId) => {
            wsRequest(workspaceId, "PUT", `/data-sources/${dataSourceId}`, {
              qs: { environment_id: body.editorEnvironment.id },
              body: { name: dataSourceName, options: [{ key: "url", value: "https://example.org", encrypted: false }] },
            }).then((res) => expectStatus(res, "update data source", [200]));
            wsRequest(workspaceId, "DELETE", `/data-sources/${dataSourceId}`).then((res) =>
              expectStatus(res, "delete data source", [200])
            );
          });
        });

        tooljetDatabaseRequest("POST", "/table", {
          table_name: uniqueTableName("wsl_tbl"),
          columns: [primaryKeyColumn, plainColumn("name")],
          foreign_keys: [],
        }).then((res) => expectStatus(res, "create ToolJet database table", [201]));

        // Custom groups are a Team feature; Free refuses them with the plan's licence error.
        wsRequest(workspaceId, "POST", "/v2/group-permissions", { body: { name: uniqueName("wsl-group") } }).then(
          (res) => expectStatus(res, "create custom group", plan === "team" ? [201] : [451])
        );
      });

      it(`should let a builder export, clone and list apps and folders without a server error (${plan}) [ATC-120]`, () => {
        const builderEmail = `cloud-wsl-builder-${Date.now()}@tooljet.test`;
        cy.apiFullUserOnboarding(fake.firstName, builderEmail, "builder", "password");
        cy.then(() => loginToWorkspace(builderEmail, workspaceId));

        cy.then(() => exportApp(workspaceId, app.id)).then((res) => expectStatus(res, "builder export", [201]));
        cy.then(() => cloneApp(workspaceId, app.id, uniqueName("wsl-builder-clone"))).then((res) =>
          expectStatus(res, "builder clone", [201])
        );
        wsRequest(workspaceId, "GET", "/folder-apps", { qs: { searchKey: "", type: "front-end" } }).then((res) =>
          expectStatus(res, "builder folder list", [200])
        );
        listApps(workspaceId).then((body) => expect(appNamesOf(body)).to.include(app.name));
        cy.then(() => loginToWorkspace(adminEmail, workspaceId));
      });
    });
  });
});
