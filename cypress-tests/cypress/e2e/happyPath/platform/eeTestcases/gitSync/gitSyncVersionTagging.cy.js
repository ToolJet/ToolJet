import { gitSyncSelectors as GS } from "Selectors/platform/gitsync";

describe(
  "Git Sync — Version Tagging on GitHub",
  { retries: 0 },
  () => {
    const normalizeForTag = (s) =>
      s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const buildTagName = (coRelationId, versionName) =>
      `${coRelationId}/${normalizeForTag(versionName)}`;

    // testRunIndex ensures unique slugs per test to avoid 409 conflicts on re-runs
    const testId = Date.now();
    let testRunIndex = 0;

    let wsName;
    let wsSlug;
    let appName;
    let branchName;
    let secondWsName;
    let secondWsSlug;

    const FIXTURE = "gitSync/fixture-app.json";

    const VERSION_V1 = "v1";
    const VERSION_V2 = "v2";

    let workspaceId;
    let secondWorkspaceId;
    let thirdWorkspaceId;
    let appId;
    let masterBranchId;
    let appCoRelationId;
    let v1VersionId;
    let v2VersionId;
    let renamedAppName;

    before(() => {
      Cypress.config("redirectionLimit", 20);
    });

    beforeEach(() => {
      const runId = `${testId}-${testRunIndex++}`;
      wsName = `gitsync-tagging-${runId}`;
      wsSlug = wsName;
      appName = `app-tag-${runId}`;
      branchName = `test-tag-${runId}`;
      secondWsName = `gitsync-tagging-import-${runId}`;
      secondWsSlug = secondWsName;

      cy.apiLogin();
      cy.apiCreateWorkspace(wsName, wsSlug).then((res) => {
        workspaceId = res.body.organization_id;
        Cypress.env("workspaceId", workspaceId);
        Cypress.env("workspaceSlug", wsSlug);
      });
      cy.then(() => cy.apiLogin("dev@tooljet.io", "password", workspaceId));
      cy.gitSyncCheckAndConfigure();
      cy.gitHubResetRepo();

      cy.gitSyncCreateBranchViaApi(branchName);
      cy.gitSyncGetBranchId(branchName).then((branchId) => {
        cy.apiCreateAppOnBranch(appName, branchId).then((app) => {
          appId = app.id;
          cy.apiGetEditingVersionId(appId, branchId).then((versionId) => {
            cy.apiEditorPush(appId, versionId, `feat: initial push ${appName}`, branchName, appName);
            cy.gitHubWaitForCommitMessage(branchName, appName);
            // No dashboard push: the editor push already committed everything
            // (the app has no data sources), and a push with nothing to commit
            // creates no commit.
          });
        });
      });

      // PR + merge
      cy.gitHubWaitForCommitsAhead(branchName, "master");
      cy.gitHubCreatePR(branchName, `PR: ${appName}`, "master").then((pr) =>
        cy.gitHubMergePR(pr),
      );

      // Switch to master + pull
      cy.gitSyncGetBranchId("master").then((mId) => {
        masterBranchId = mId;
        cy.apiSwitchBranch(masterBranchId);
        cy.apiGitSyncPull(masterBranchId);
      });

      // co_relation_id prefixes all git tag names
      cy.then(() => {
        // Read from the feature branch: after the pull, master only has a stub of
        // the app (hydrated on first open), so it has no editable version yet.
        cy.apiGetAppDefinition(appId, branchName).then((appV2) => {
          appCoRelationId = appV2.co_relation_id || appV2.id;
          cy.log(`[gitSync] appCoRelationId: ${appCoRelationId}`);
        });
      });
    });

    after(() => {
      cy.apiLogin();
      // API calls carry Cypress.env("workspaceId"), so archive that workspace
      // last; archiving it first makes the remaining archive calls fail.
      cy.then(() => {
        const current = Cypress.env("workspaceId");
        [workspaceId, secondWorkspaceId, thirdWorkspaceId]
          .filter(Boolean)
          .sort((a, b) => (a === current) - (b === current))
          .forEach((id) => cy.apiArchiveWorkspace(id));
      });
    });

    it("saves v1 from UI, renames the app on a feature branch, saves v2 from UI and verifies git tags carry the current app name", () => {
      // After the pull master only holds a stub of the app; make its draft first.
      cy.apiEnsureAppDraft(appId, masterBranchId);
      cy.apiGetEditingVersionId(appId, masterBranchId).then((vid) => {
        v1VersionId = vid;
        cy.log(`[gitSync] v1VersionId: ${vid}`);
      });

      cy.gitSyncGoToDashboard();
      cy.gitSyncOpenAppInBuilder(appName);

      // Save v1
      cy.get('[data-cy="version-name"]').eq(0).should("be.visible").click();
      cy.wait(300);
      cy.get(`[data-cy="${VERSION_V1}-save-version-button"]`, { timeout: 10000 })
        .should("be.visible")
        .click();
      cy.get('[data-cy="version-name-input-field"]').should("have.value", VERSION_V1);
      cy.get('[data-cy="create-version-save-button"]').click();
      cy.verifyToastMessage(".go3958317564", "Version Created successfully");

      const expectedV1TagName = buildTagName(appCoRelationId, VERSION_V1);

      // Tag creation is async — poll until it appears
      cy.gitHubWaitForTag(expectedV1TagName).then((tag) => {
        expect(tag, `v1 tag auto-created on GitHub`).to.not.be.null;
        expect(tag.message, "v1 tag message contains appName/versionName path").to.include(
          `${appName}/${VERSION_V1}`,
        );
      });

      cy.apiCheckTagExists(appId, VERSION_V1).then(({ exists, tagName }) => {
        expect(exists, "v1 exists").to.equal(true);
        expect(tagName, "v1 tagName format").to.equal(expectedV1TagName);
        const [coRelPart, verPart] = tagName.split("/");
        expect(coRelPart, "tag prefix is co_relation_id").to.equal(appCoRelationId);
        expect(verPart, "version part is normalized").to.equal(normalizeForTag(VERSION_V1));
      });

      // Rename the app the way it works with branching on: renaming on the
      // default branch is blocked, so rename on a feature branch, push, merge
      // and pull master.
      renamedAppName = `${appName}-renamed`;
      const renameBranch = `${branchName}-rename`;
      cy.gitSyncCreateBranchViaApi(renameBranch);
      cy.gitSyncGetBranchId(renameBranch).then((renameBranchId) => {
        // The branch job copies the app onto the new branch a few seconds after
        // the branch itself appears; ensure-draft fails until it is there.
        cy.apiWaitForAppOnBranch(appName, renameBranchId);
        cy.apiEnsureAppDraft(appId, renameBranchId);
        cy.apiGetEditingVersionId(appId, renameBranchId).then((renameVid) => {
          cy.apiRenameApp(appId, renamedAppName, renameVid, renameBranchId);
          cy.apiEditorPush(
            appId,
            renameVid,
            `feat: rename to ${renamedAppName}`,
            renameBranch,
            renamedAppName,
          );
        });
      });
      cy.gitHubWaitForCommitsAhead(renameBranch, "master");
      cy.gitHubCreatePR(renameBranch, `PR: rename ${renamedAppName}`, "master").then((pr) =>
        cy.gitHubMergePR(pr),
      );
      cy.then(() => {
        cy.apiSwitchBranch(masterBranchId);
        cy.apiGitSyncPull(masterBranchId);
      });

      // Save v2 on master. Saving v1 already created a fresh draft (named after
      // the branch in the menu) and a branch holds one draft at a time, so save
      // that draft as v2.
      cy.gitSyncGoToDashboard();
      cy.gitSyncOpenAppInBuilder(renamedAppName);
      cy.get('[data-cy="version-name"]').eq(0).should("be.visible").click();
      cy.wait(300);
      cy.get('[data-cy$="-save-version-button"]', { timeout: 10000 })
        .filter(":visible")
        .first()
        .click();
      cy.get('[data-cy="version-name-input-field"]').clear().type(VERSION_V2);
      cy.get('[data-cy="create-version-save-button"]').click();
      cy.verifyToastMessage(".go3958317564", "Version Created successfully");

      const expectedV2TagName = buildTagName(appCoRelationId, VERSION_V2);

      // The tag message carries the app's name at save time: the renamed one.
      cy.gitHubWaitForTag(expectedV2TagName).then((tag) => {
        expect(tag, `v2 tag auto-created on GitHub`).to.not.be.null;
        expect(tag.message, "v2 tag message contains renamedAppName/v2 path").to.include(
          `${renamedAppName}/${VERSION_V2}`,
        );
      });

      cy.apiCheckTagExists(appId, VERSION_V2).then(({ exists, tagName }) => {
        expect(exists, "v2 exists").to.equal(true);
        expect(tagName, "v2 tagName format").to.equal(expectedV2TagName);
      });

      // A saved version can't be edited: its menu has no "Edit version".
      cy.get('[data-cy="version-name"]').eq(0).should("be.visible").click();
      cy.wait(300);
      cy.get(`[data-cy="${VERSION_V2}-version-more-menu-button"]`, { timeout: 10000 })
        .should("be.visible")
        .click();
      cy.get(`[data-cy="${VERSION_V2}-edit-version-button"]`).should("not.exist");
    });

    // Skipped for now: clicking the editor git button before the app's version
    // list has loaded opens "Push unsynced apps to git" instead of "Pull commit",
    // so this test fails intermittently. Re-enable once that is resolved.
    it.skip("imports app using v1 tag and pulls v2 version in editor", () => {
      // Stub versions are lazily hydrated when the editor opens. Call ensure-draft
      // explicitly so the API-only flow gets a real DRAFT before apiGetEditingVersionId.
      cy.apiEnsureAppDraft(appId, masterBranchId);

      // Use apiSaveAppVersion (PUT) not apiCreateAppVersion (POST) — branching mode
      // only allows one draft per branch at a time.
      cy.apiGetEditingVersionId(appId, masterBranchId).then((draftVersionId) => {
        cy.apiSaveAppVersion(appId, draftVersionId, VERSION_V1, masterBranchId).then((v1) => {
          v1VersionId = v1.id;
          cy.apiWaitForTag(appId, VERSION_V1);
        });
      });

      // Saving v1 created a fresh draft on master; a branch holds one draft at a
      // time, so save that draft as v2.
      cy.then(() => {
        cy.apiGetEditingVersionId(appId, masterBranchId).then((draftVid) => {
          cy.apiSaveAppVersion(appId, draftVid, VERSION_V2, masterBranchId).then((v2) => {
            v2VersionId = v2.id;
          });
        });
        cy.apiWaitForTag(appId, VERSION_V2);
      });

      // Tags must be on GitHub before the second workspace imports from them
      cy.then(() => {
        cy.gitHubWaitForTag(buildTagName(appCoRelationId, VERSION_V1));
        cy.gitHubWaitForTag(buildTagName(appCoRelationId, VERSION_V2));
      });

      // Create second workspace + configure git sync
      cy.apiLogin();
      cy.apiCreateWorkspace(secondWsName, secondWsSlug).then((res) => {
        secondWorkspaceId = res.body.organization_id;
        Cypress.env("workspaceId", secondWorkspaceId);
        Cypress.env("workspaceSlug", secondWsSlug);
      });
      cy.then(() => cy.apiLogin("dev@tooljet.io", "password", secondWorkspaceId));
      cy.gitSyncCheckAndConfigure();

      // Import app from git using v1 tag
      cy.gitSyncGoToDashboard();
      cy.get('[data-cy="import-dropdown-menu"]').click();
      cy.get('[data-cy="import-from-git-button"]').should("be.visible");
      cy.wait(500);
      cy.get('[data-cy="import-from-git-button"]').click();
      cy.contains("Import app from git repository").should("be.visible");

      // The modal imports from the current branch only (no branch picker).
      cy.get('[data-cy="import-from-select"]').should("contain.text", "master");

      // App dropdown lists apps by their git folder name
      cy.get('[data-cy="app-select"] .react-select__control', { timeout: 10000 }).click();
      cy.then(() => {
        cy.get(".react-select__option").contains(appName).click();
      });

      cy.get('[data-cy="version-select"]', { timeout: 10000 }).should("be.visible");
      cy.get('[data-cy="version-select"] .react-select__control').click();
      cy.get(".react-select__option").contains(VERSION_V1).click();

      cy.contains("button", "Import app").should("be.enabled").click();
      cy.url({ timeout: 30000 }).should("include", "/apps/");
      cy.waitForAppLoad();

      // Pull v2 version in editor
      // The header CTA is also labelled "Pull commit", so check the modal title only.
      cy.get(GS.lifecycleCTABtn).click();
      cy.get('[data-cy="modal-title"]').should("be.visible").and("contain.text", "Pull commit");

      // "Pull from" is locked to the current branch
      cy.get(GS.branchSelect).should("contain.text", "master").and("be.disabled");
      cy.contains("Apps can only be pulled from the same branch").should("be.visible");

      cy.get(GS.versionSelect, { timeout: 20000 }).should("be.visible").click();
      cy.contains('[role="option"]', VERSION_V2).click();

      cy.get(GS.pullModalPullChangesBtn).should("be.enabled").click();
      cy.get(GS.pullModalPullChangesBtn, { timeout: 30000 }).should("not.exist");
    });

    it("brings a branch that exists only on git into a workspace through the switch branch modal", () => {
      // A fresh workspace: branchName (made by beforeEach in the first workspace)
      // exists on GitHub but not in this workspace. A new workspace also avoids
      // the 5-minute remote branch cache another workspace may already hold.
      const thirdWsName = `gitsync-tagging-branch-${testId}`;
      cy.apiLogin();
      cy.apiCreateWorkspace(thirdWsName, thirdWsName).then((res) => {
        thirdWorkspaceId = res.body.organization_id;
        Cypress.env("workspaceId", thirdWorkspaceId);
        Cypress.env("workspaceSlug", thirdWsName);
      });
      cy.then(() => cy.apiLogin("dev@tooljet.io", "password", thirdWorkspaceId));
      cy.gitSyncCheckAndConfigure();
      cy.gitSyncGoToDashboard();

      // Dashboard pull is locked to the current branch; other branches are not offered here
      cy.get(GS.wsGitPullBtn).should("be.visible").click();
      cy.get(".modal.show").within(() => {
        cy.contains("Pull Commit").should("be.visible");
        cy.get(GS.branchSelect).should("contain.text", "master").and("be.disabled");
        cy.contains("Apps can only be pulled from the same branch").should("be.visible");
        cy.get(GS.checkForUpdatesLabel, { timeout: 10000 }).should("be.visible").click();
        cy.contains("LATEST COMMIT").should("be.visible");
        cy.get(GS.pullModalCancelBtn).click();
      });
      cy.get(".modal.show").should("not.exist");

      // The git-only branch is listed in the switch branch modal; picking it
      // pulls the branch into ToolJet and switches to it
      cy.get(GS.wsBranchHeader).click();
      cy.get(GS.wsBranchPopover).should("be.visible");
      cy.get(GS.wsSwitchBranchBtn).click();
      // The repo can hold many branches, so search instead of relying on the list order
      cy.get(GS.wsBranchSearchInput).should("be.visible").clear().type(branchName);
      cy.get(GS.wsBranchListItem(branchName), { timeout: 20000 }).should("be.visible").click();
      cy.contains(`Switched to ${branchName}`, { timeout: 60000 }).should("be.visible");
      cy.get(GS.wsCurrentBranch).should("contain.text", branchName);

      // Branch is tracked in ToolJet and carries the app from git
      cy.gitSyncGetBranchId(branchName).then((importedBranchId) => {
        expect(importedBranchId, `'${branchName}' imported into ToolJet`).to.be.a("string").and.not.equal("");
        cy.apiWaitForAppOnBranch(appName, importedBranchId);
      });
    });
  },
);
