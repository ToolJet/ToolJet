import { gitSyncSelectors as GS } from "Selectors/platform/gitsync";

/**
 * @tjType   andConfigure.check
 * @tjBlock  gitSync
 * @tjUsage  cy.gitSyncCheckAndConfigure()
 */
Cypress.Commands.add("gitSyncCheckAndConfigure", () => {
  return cy.getAuthHeaders().then((headers) => {
    const orgId = Cypress.env("workspaceId");

    return cy
      .request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/git-sync/${orgId}/status`,
        headers,
        failOnStatusCode: false,
      })
      .then((res) => {
        const isConfigured =
          res.status === 200 && res.body?.is_finalized && res.body?.is_enabled;

        if (isConfigured) {
          Cypress.log({
            message:
              "[gitSync] Already configured and enabled — skipping setup",
          });
          return cy.gitSyncEnableBranching();
        }

        Cypress.log({
          message:
            "[gitSync] Not configured — setting up GitHub HTTPS git sync via API",
        });

        const privateKey = Cypress.env("GITHUB_PRIVATE_KEY");

        return cy
          .request({
            method: "POST",
            url: `${Cypress.env("server_host")}/api/git-sync/configs`,
            headers,
            body: {
              gitUrl: Cypress.env("GITHUB_REPO_URL"),
              branchName: "master",
              githubEnterpriseUrl: "",
              githubEnterpriseApiUrl: "",
              githubAppId: Cypress.env("GITHUB_APP_ID"),
              githubAppInstallationId: Cypress.env(
                "GITHUB_APP_INSTALLATION_ID",
              ),
              githubAppPrivateKey: privateKey,
              useEnvConfig: false,
              gitType: "github_https",
            },
          })
          .then((configRes) => {
            expect(configRes.status, "Git sync config").to.equal(201);
            Cypress.log({
              message: "[gitSync] GitHub HTTPS configured and enabled",
            });
            return cy.gitSyncEnableBranching();
          });
      });
  });
});

// A new git config starts in single-branch mode (is_branching_enabled = false):
// the branch list then hides feature branches and the default branch is not
// locked. These specs test multi-branch mode, so turn branching on the way the
// "Branching" toggle in Workspace settings → Git sync does.
/**
 * @tjType   branching.enable
 * @tjBlock  gitSync
 * @tjUsage  cy.gitSyncEnableBranching()
 */
Cypress.Commands.add("gitSyncEnableBranching", () => {
  return cy.getAuthHeaders().then((headers) => {
    const orgId = Cypress.env("workspaceId");
    return cy
      .request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/git-sync/${orgId}`,
        headers,
      })
      .then((res) => {
        const orgGit = res.body?.organization_git;
        expect(orgGit?.id, "Git sync config id").to.be.a("string");
        expect(
          orgGit?.multi_branch_licensed,
          "License allows multi-branch git sync",
        ).to.equal(true);
        if (orgGit.is_branching_enabled) return;

        return cy
          .request({
            method: "PUT",
            url: `${Cypress.env("server_host")}/api/git-sync/${orgGit.id}/is-branching-enabled`,
            headers,
            body: { isBranchingEnabled: true },
          })
          .then((putRes) => {
            expect(putRes.status, "Enable branching").to.be.oneOf([200, 204]);
            Cypress.log({ message: "[gitSync] Branching enabled" });
          });
      });
  });
});

/**
 * @tjType   branchId.get
 * @tjBlock  gitSync
 * @tjUsage  cy.gitSyncGetBranchId(branchName)
 */
Cypress.Commands.add("gitSyncGetBranchId", (branchName) => {
  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/workspace-branches`,
        headers,
      })
      .then((res) => {
        const branches = Array.isArray(res.body)
          ? res.body
          : res.body?.branches || [];
        const branch = branches.find((b) => b?.name === branchName);
        return branch?.id || "";
      });
  });
});

/**
 * @tjType   branch.create
 * @tjBlock  gitSync
 * @tjUsage  cy.gitSyncCreateBranchViaApi(branchName)
 */
Cypress.Commands.add("gitSyncCreateBranchViaApi", (branchName) => {
  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/workspace-branches`,
        headers,
      })
      .then((res) => {
        const branches = Array.isArray(res.body)
          ? res.body
          : res.body?.branches || [];
        const exists = branches.some((b) => b?.name === branchName);

        if (exists) {
          Cypress.log({
            message: `[gitSync] Branch '${branchName}' already exists`,
          });
          return;
        }

        return cy
          .request({
            method: "POST",
            url: `${Cypress.env("server_host")}/api/workspace-branches`,
            headers,
            body: { name: branchName },
          })
          .then((branchRes) => {
            expect(branchRes.status, `Create branch '${branchName}'`).to.equal(
              201,
            );
            // Branch creation runs as a background job: the API answers
            // { enqueued: true } before the branch exists. Wait for it.
            return cy.gitSyncWaitForBranch(branchName);
          });
      });
  });
});

// Polls the workspace branch list until `branchName` exists, then yields its id.
/**
 * @tjType   branch.wait
 * @tjBlock  gitSync
 * @tjUsage  cy.gitSyncWaitForBranch(branchName)
 */
Cypress.Commands.add(
  "gitSyncWaitForBranch",
  (branchName, { timeout = 90000, interval = 2000 } = {}) => {
    const deadline = Date.now() + timeout;
    const poll = () =>
      cy.gitSyncGetBranchId(branchName).then((branchId) => {
        if (branchId) {
          Cypress.log({
            message: `[gitSync] Branch '${branchName}' ready (${branchId})`,
          });
          return cy.wrap(branchId, { log: false });
        }
        if (Date.now() > deadline) {
          throw new Error(
            `[gitSync] Branch '${branchName}' not created within ${timeout / 1000}s`,
          );
        }
        return cy.wait(interval, { log: false }).then(poll);
      });
    return poll();
  },
);

/**
 * @tjType   app.import
 * @tjBlock  gitSync
 * @tjUsage  cy.gitSyncImportAppFromFixture(FIXTURE, appName, branchName)
 */
Cypress.Commands.add(
  "gitSyncImportAppFromFixture",
  (fixturePath, appName, branchName) => {
    return cy.getAuthHeaders().then((headers) => {
      const orgId = Cypress.env("workspaceId");

      return cy
        .request({
          method: "GET",
          url: `${Cypress.env("server_host")}/api/workspace-branches`,
          headers,
        })
        .then((branchRes) => {
          const branches = Array.isArray(branchRes.body)
            ? branchRes.body
            : branchRes.body?.branches || [];
          const branch = branches.find((b) => b?.name === branchName);
          const branchId = branch?.id || "";

          return cy.fixture(fixturePath).then((fixtureData) => {
            fixtureData.organization_id = orgId;

            // Override app name in fixture
            fixtureData.app = (fixtureData.app || []).map((app) => ({
              ...app,
              appName,
              definition: app.definition?.appV2
                ? {
                    ...app.definition,
                    appV2: { ...app.definition.appV2, name: appName },
                  }
                : app.definition,
            }));

            if (branchId) fixtureData.branchId = branchId;

            return cy
              .request({
                method: "POST",
                url: `${Cypress.env("server_host")}/api/v2/resources/import`,
                // The server takes the branch from the branch_id query param
                // (default branch when absent) and it wins over body.branchId.
                qs: branchId ? { branch_id: branchId } : undefined,
                headers: {
                  tj_auth_token: headers.Cookie.replace("tj_auth_token=", ""),
                  "tj-workspace-id": orgId,
                },
                body: fixtureData,
              })
              .then((importRes) => {
                expect(importRes.status, `Import app '${appName}'`).to.equal(
                  201,
                );
                const appId = importRes.body?.imports?.app?.[0]?.id;
                Cypress.env("appId", appId);
                Cypress.log({
                  message: `[gitSync] App '${appName}' imported to branch '${branchName}' (id: ${appId})`,
                });
                return appId;
              });
          });
        });
    });
  },
);

/**
 * @tjType   branch.create
 * @tjBlock  gitSync
 * @tjUsage  cy.gitSyncCreateBranchViaUI(branchName)
 */
Cypress.Commands.add("gitSyncCreateBranchViaUI", (branchName) => {
  cy.get("body").then(($body) => {
    if ($body.find(GS.wsBranchPopover).length === 0) {
      cy.get(GS.wsBranchHeader).click();
    }
  });
  cy.get(GS.wsBranchPopover).should("be.visible");
  cy.get(GS.wsCreateBranchBtn).click();

  cy.get(GS.branchNameInput).should("be.visible").clear().type(branchName);
  cy.contains("button", "Create branch").click();

  cy.get(GS.branchNameInput).should("not.exist");
  // Branch creation is a background job: the header stays on the current
  // branch and a notification arrives when the branch is ready. Wait for it,
  // then switch to it from the branch menu like a user would.
  cy.gitSyncWaitForBranch(branchName);
  cy.gitSyncSwitchBranch(branchName);
  cy.log(`[gitSync] Branch '${branchName}' created via UI`);
});

/**
 * @tjType   branch.switch
 * @tjBlock  gitSync
 * @tjUsage  cy.gitSyncSwitchBranch(branchName)
 */
Cypress.Commands.add("gitSyncSwitchBranch", (branchName) => {
  cy.get(GS.wsBranchHeader).click();
  cy.get(GS.wsBranchPopover).should("be.visible");
  cy.get(GS.wsSwitchBranchBtn).click();

  cy.get(GS.wsBranchSearchInput).should("be.visible").clear().type(branchName);
  cy.get(GS.wsBranchListItem(branchName)).should("be.visible").click();

  cy.wait(1000);
  cy.get(GS.wsCurrentBranch).should("contain.text", branchName);
  cy.log(`[gitSync] Switched to branch '${branchName}'`);
});

/**
 * @tjBlock  gitSync
 * @tjUsage  cy.gitSyncDashboardPush(message)
 */
Cypress.Commands.add("gitSyncDashboardPush", (message) => {
  // The "Commit" CTA button is only rendered when the URL includes "data-sources".
  // Navigate there so the button is visible, then open the push modal.
  const workspace = Cypress.env("workspaceSlug") || "";
  const dsUrl = workspace ? `/${workspace}/data-sources` : "/data-sources";
  cy.visit(dsUrl, { redirectionLimit: 20 });
  cy.wait(3000);

  cy.get(GS.wsGitCommitBtn, { timeout: 15000 }).should("be.visible").click();

  cy.get(GS.modalTitle).should("be.visible");
  cy.get(GS.commitMessageInput).should("be.visible").and("have.value", "");
  cy.get(GS.modalCommitBtn).should("be.disabled");

  cy.get(GS.commitMessageInput).type(message);

  cy.wait(2000);
  cy.get(GS.modalCommitBtn).should("be.enabled").click();

  // Wait for modal to close = success
  cy.get(GS.commitMessageInput, { timeout: 45000 }).should("not.exist");
  cy.wait(2000);
  cy.log(`[gitSync] Dashboard commit pushed: "${message}"`);
});


/**
 * @tjType   forCommitsAhead.wait
 * @tjBlock  gitSync
 * @tjUsage  cy.gitHubWaitForCommitsAhead(branchName, "master")
 */
Cypress.Commands.add(
  "gitHubWaitForCommitsAhead",
  (headBranch, baseBranch = "master", retries = 10) => {
    const owner = Cypress.env("GITHUB_REPO_OWNER");
    const repo = Cypress.env("GITHUB_REPO_NAME");

    const check = (remaining) => {
      return cy
        .request({
          method: "GET",
          url: `https://api.github.com/repos/${owner}/${repo}/compare/${baseBranch}...${headBranch}`,
          headers: {
            Authorization: `Bearer ${Cypress.env("GITHUB_TOKEN")}`,
            Accept: "application/vnd.github+json",
          },
        })
        .then((res) => {
          const aheadBy = res.body.ahead_by;
          if (aheadBy > 0) {
            Cypress.log({
              message: `[gitSync] Branch '${headBranch}' is ${aheadBy} commit(s) ahead of '${baseBranch}'`,
            });
            return;
          }
          if (remaining <= 0) {
            throw new Error(
              `Branch '${headBranch}' has no commits ahead of '${baseBranch}' after waiting`,
            );
          }
          Cypress.log({
            message: `[gitSync] Branch not ahead yet, retrying... (${remaining} left)`,
          });
          return cy.wait(3000).then(() => check(remaining - 1));
        });
    };

    return check(retries);
  },
);

/**
 * @tjType   pr.create
 * @tjBlock  gitSync
 * @tjUsage  cy.gitHubCreatePR(branchName, `PR: ${appName}`, "master")
 */
Cypress.Commands.add(
  "gitHubCreatePR",
  (headBranch, title, baseBranch = "master") => {
    const owner = Cypress.env("GITHUB_REPO_OWNER");
    const repo = Cypress.env("GITHUB_REPO_NAME");

    return cy
      .request({
        method: "POST",
        url: `https://api.github.com/repos/${owner}/${repo}/pulls`,
        headers: {
          Authorization: `Bearer ${Cypress.env("GITHUB_TOKEN")}`,
          Accept: "application/vnd.github+json",
        },
        body: { title, head: headBranch, base: baseBranch },
      })
      .then((res) => {
        expect(res.status, "GitHub create PR").to.equal(201);
        Cypress.env("prNumber", res.body.number);
        Cypress.log({
          message: `[gitSync] PR #${res.body.number} created: ${headBranch} → ${baseBranch}`,
        });
        return res.body.number;
      });
  },
);

/**
 * @tjType   pr.merge
 * @tjBlock  gitSync
 * @tjUsage  cy.gitHubMergePR(pr)
 */
Cypress.Commands.add("gitHubMergePR", (prNumber = Cypress.env("prNumber")) => {
  const owner = Cypress.env("GITHUB_REPO_OWNER");
  const repo = Cypress.env("GITHUB_REPO_NAME");

  return cy
    .request({
      method: "PUT",
      url: `https://api.github.com/repos/${owner}/${repo}/pulls/${prNumber}/merge`,
      headers: {
        Authorization: `Bearer ${Cypress.env("GITHUB_TOKEN")}`,
        Accept: "application/vnd.github+json",
      },
      body: { merge_method: "squash" },
    })
    .then((res) => {
      expect(res.status, `GitHub merge PR #${prNumber}`).to.equal(200);
      Cypress.log({ message: `[gitSync] PR #${prNumber} merged to main` });
    });
});

/**
 * @tjType   branch.delete
 * @tjBlock  gitSync
 * @tjUsage  cy.gitHubDeleteBranch(branchName)
 */
Cypress.Commands.add("gitHubDeleteBranch", (branchName) => {
  const owner = Cypress.env("GITHUB_REPO_OWNER");
  const repo = Cypress.env("GITHUB_REPO_NAME");

  return cy
    .request({
      method: "DELETE",
      url: `https://api.github.com/repos/${owner}/${repo}/git/refs/heads/${branchName}`,
      headers: {
        Authorization: `Bearer ${Cypress.env("GITHUB_TOKEN")}`,
        Accept: "application/vnd.github+json",
      },
      failOnStatusCode: false,
    })
    .then((res) => {
      Cypress.log({
        message: `[gitSync] GitHub branch '${branchName}' deleted (${res.status})`,
      });
    });
});


/**
 * @tjBlock  gitSync
 * @tjUsage  cy.gitSyncGoToDashboard()
 */
Cypress.Commands.add("gitSyncGoToDashboard", () => {
  const workspace = Cypress.env("workspaceSlug") || "";
  const url = workspace ? `/${workspace}` : "/";
  cy.visit(url, { redirectionLimit: 20 });
  cy.wait(3000);
  cy.get('[data-cy="dashboard-section-header"]', { timeout: 30000 }).should(
    "be.visible",
  );
});


/**
 * @tjType   module.create
 * @tjBlock  shared
 * @tjUsage  cy.apiCreateModule(moduleName, branchId)
 */
Cypress.Commands.add("apiCreateModule", (moduleName, branchId) => {
  return cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/modules`,
        headers,
        body: { name: moduleName, icon: "floppydisk", type: "module", branchId },
      })
      .then((res) => {
        expect(res.status, `Create module '${moduleName}'`).to.equal(201);
        const module = res.body;
        Cypress.log({ message: `[gitSync] Module '${moduleName}' created (id: ${module.id})` });
        return module;
      }),
  );
});

/**
 * @tjType   moduleCorrelationId.get
 * @tjBlock  gitSync
 * @tjUsage  cy.apiGetModuleCorrelationId(module.id)
 */
Cypress.Commands.add("apiGetModuleCorrelationId", (moduleId) => {
  return cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/apps/${moduleId}`,
        headers,
      })
      .then((res) => {
        expect(res.status).to.equal(200);
        const correlationId =
          res.body?.co_relation_id ||
          res.body?.app?.co_relation_id ||
          res.body?.data?.co_relation_id;
        expect(correlationId, "co_relation_id on module").to.be.a("string");
        return correlationId;
      }),
  );
});

/**
 * @tjType   module.rename
 * @tjBlock  gitSync
 * @tjUsage  cy.apiRenameModule(module.id, renamedName, branchId)
 */
Cypress.Commands.add("apiRenameModule", (moduleId, newName, branchId) => {
  // With multi-branching on, the server refuses a rename without a feature-branch
  // context (400 "missing branch_id"). Send the branch in the body and the header.
  return cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        method: "PUT",
        url: `${Cypress.env("server_host")}/api/modules/${moduleId}`,
        headers: branchId ? { ...headers, "x-branch-id": branchId } : headers,
        body: { app: { name: newName, ...(branchId && { branch_id: branchId }) } },
      })
      .then((res) => {
        expect(res.status, `Rename module to '${newName}'`).to.be.oneOf([200, 201, 204]);
        Cypress.log({ message: `[gitSync] Module ${moduleId} renamed to '${newName}'` });
      }),
  );
});


/**
 * @tjType   app.create
 * @tjBlock  gitSync
 * @tjUsage  cy.apiCreateAppOnBranch(appName, branchId)
 */
Cypress.Commands.add("apiCreateAppOnBranch", (appName, branchId) => {
  return cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/apps`,
        headers,
        body: { name: appName, icon: "floppydisk", type: "front-end", branchId },
      })
      .then((res) => {
        expect(res.status, `Create app '${appName}'`).to.equal(201);
        const app = res.body;
        Cypress.log({ message: `[gitSync] App '${appName}' created (id: ${app.id})` });
        return app;
      }),
  );
});

/**
 * @tjType   appIdByName.get
 * @tjBlock  gitSync
 * @tjUsage  cy.apiGetAppIdByNameOnBranch(appName, branchId2)
 */
Cypress.Commands.add("apiGetAppIdByNameOnBranch", (appName, branchId) => {
  return cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/apps?page=1&folder=&searchKey=${encodeURIComponent(appName)}&type=front-end&branch_id=${branchId}`,
        headers,
      })
      .then((res) => {
        expect(res.status).to.equal(200);
        const apps = res.body?.apps || res.body?.meta?.apps || res.body || [];
        const match = (Array.isArray(apps) ? apps : []).find((a) => a?.name === appName);
        return match?.id || null;
      }),
  );
});

/**
 * @tjType   appOnBranch.wait
 * @tjBlock  gitSync
 * @tjUsage  cy.apiWaitForAppOnBranch(appName, branchId)
 */
// A new branch's app copies are written by the branch-creation job a few
// seconds after the branch itself appears. Poll until the app is listed.
Cypress.Commands.add(
  "apiWaitForAppOnBranch",
  (appName, branchId, { timeout = 60000, interval = 2000 } = {}) => {
    const deadline = Date.now() + timeout;
    const poll = () =>
      cy.apiGetAppIdByNameOnBranch(appName, branchId).then((appId) => {
        if (appId) return cy.wrap(appId, { log: false });
        if (Date.now() > deadline) {
          throw new Error(
            `[gitSync] App '${appName}' not on branch ${branchId} within ${timeout / 1000}s`,
          );
        }
        return cy.wait(interval, { log: false }).then(poll);
      });
    return poll();
  },
);
