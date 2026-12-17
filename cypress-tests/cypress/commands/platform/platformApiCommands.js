const envVar = Cypress.env("environment");

const licenseKeys = {
  valid: Cypress.env("validLicenseKey"),
  expired: Cypress.env("expiredLicenseKey"),
};

/**
 * @tjBlock  shared
 * @tjUsage  cy.apiLogin()
 */
Cypress.Commands.add(
  "apiLogin",
  (
    userEmail = "dev@tooljet.io",
    userPassword = "password",
    workspaceId = "",
    redirection = "/",
  ) => {
    cy.request({
      url: `${Cypress.env("server_host")}/api/authenticate/${workspaceId}`,
      method: "POST",
      body: {
        email: userEmail,
        password: userPassword,
        redirectTo: redirection,
      },
    })
      .its("body")
      .then((res) => {
        Cypress.env("workspaceId", res.current_organization_id);

        Cypress.log({
          name: "Api login",
          displayName: "LOGIN: ",
          message: `: Success`,
        });
      });
  },
);

/**
 * @tjBlock  shared
 * @tjUsage  cy.apiLogout()
 */
Cypress.Commands.add("apiLogout", (cachedHeader = false) => {
  cy.getAuthHeaders(cachedHeader).then((headers) => {
    cy.request(
      {
        method: "GET",
        url: `${Cypress.env("server_host")}/api/session/logout`,
        headers: headers,
      },
      { log: false },
    ).then((response) => {
      expect(response.status).to.equal(200);
    });
  });
});

/**
 * @tjType   environments.get
 * @tjBlock  shared
 * @tjUsage  cy.apiGetEnvironments()
 */
Cypress.Commands.add("apiGetEnvironments", () => {
  cy.getAuthHeaders().then((headers) => {
    cy.request({
      method: "GET",
      url: `${Cypress.env("server_host")}/api/app-environments`,
      headers: headers,
    }).then((response) => {
      expect(response.status).to.equal(200);
      return response.body.environments;
    });
  });
});

/**
 * @tjType   workspace.create
 * @tjBlock  shared
 * @tjUsage  cy.apiCreateWorkspace(wsName, wsSlug)
 */
Cypress.Commands.add(
  "apiCreateWorkspace",
  (workspaceName, workspaceSlug, cacheHeaders = false) => {
    cy.getAuthHeaders().then((headers) => {
      return cy
        .request({
          method: "POST",
          url: `${Cypress.env("server_host")}/api/organizations`,
          headers: headers,
          body: {
            name: workspaceName,
            slug: workspaceSlug,
          },
          log: false,
        })
        .then((response) => {
          expect(response.status).to.equal(201);
          Cypress.log({
            name: "Create Workspace :",
            message: ` ${workspaceName}`,
          });
          // Cypress.env("workspaceId", response.body.organization_id);
          return response;
        });
    });
  },
);

/**
 * @tjBlock  shared
 * @tjUsage  cy.apiUserInvite(name, email)
 */
Cypress.Commands.add(
  "apiUserInvite",
  (userName, userEmail, userRole = "end-user", metaData = {}, groups = []) => {
    let normalizedMetaData = metaData;
    if (Array.isArray(metaData)) {
      normalizedMetaData = Object.fromEntries(metaData);
    }

    const requestBody = {
      email: userEmail,
      firstName: userName,
      groups: groups,
      lastName: "",
      role: userRole,
      userMetadata: normalizedMetaData,
    };

    return cy.getAuthHeaders().then((headers) => {
      return cy
        .request(
          {
            method: "POST",
            url: `${Cypress.env("server_host")}/api/organization-users`,
            headers: headers,
            body: requestBody,
          },
          { log: false },
        )
        .then((response) => {
          expect(response.status).to.equal(201);
        });
    });
  },
);

/**
 * @tjType   workspaceConstant.create
 * @tjBlock  shared
 * @tjUsage  cy.apiCreateWorkspaceConstant(CONSTANT_NAME, DS_BASE_URL, ["Global"], ["development", "staging", "production"])
 */
Cypress.Commands.add(
  "apiCreateWorkspaceConstant",
  (constantName, value, types = [], environmentNames = []) => {
    cy.apiGetEnvironments().then((environments) => {
      const envIds = environmentNames
        .map((name) => environments.find((env) => env.name === name)?.id)
        .filter(Boolean);

      cy.getAuthHeaders().then((headers) => {
        types.forEach((type) => {
          cy.request({
            method: "POST",
            url: `${Cypress.env("server_host")}/api/organization-constants`,
            headers: headers,
            body: {
              constant_name: constantName,
              value: value,
              type: type,
              environments: envIds,
            },
          }).then((createResponse) => {
            expect(createResponse.status).to.equal(201);
            const id = createResponse.body.constant.id;
          });
        });
      });
    });
  },
);

/**
 * @tjType   wsConstant.update
 * @tjBlock  shared
 * @tjUsage  cy.apiUpdateWsConstant(data.secretId, "prod-secret", "production")
 */
Cypress.Commands.add("apiUpdateWsConstant", (id, updateValue, envName) => {
  cy.apiGetEnvironments().then((environments) => {
    const environment = environments.find((env) => env.name === envName);
    const envId = environment.id;

    cy.getAuthHeaders().then((headers) => {
      cy.request({
        method: "PATCH",
        url: `${Cypress.env("server_host")}/api/organization-constants/${id}`,
        headers: headers,
        body: {
          value: String(updateValue),
          environment_id: envId,
        },
      }).then((response) => {
        expect(response.status).to.equal(200);
        response.body;
      });
    });
  });
});

/**
 * @tjType   groupId.get
 * @tjBlock  shared
 * @tjUsage  cy.apiGetGroupId(data.g1)
 */
Cypress.Commands.add("apiGetGroupId", (groupName) => {
  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/v2/group-permissions`,
        headers: headers,
        log: false,
      })
      .then((response) => {
        expect(response.status).to.equal(200);
        const group = response.body.groupPermissions.find(
          (g) => g.name === groupName,
        );
        if (!group) throw new Error(`Group with name ${groupName} not found`);
        return group.id;
      });
  });
});

/**
 * @tjType   datasourceIds.get
 * @tjBlock  shared
 * @tjUsage  cy.apiGetDatasourceIds([dataSourceName])
 */
Cypress.Commands.add("apiGetDatasourceIds", (datasourceNames) => {
  const namesArray = Array.isArray(datasourceNames)
    ? datasourceNames
    : [datasourceNames];

  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/data-sources/${Cypress.env("workspaceId")}`,
        headers: headers,
        log: false,
      })
      .then((response) => {
        expect(response.status).to.equal(200);

        const dsIds = namesArray
          .map((dsName) => {
            const normalizedSearchName = dsName.toLowerCase().trim();
            const ds = response.body.data_sources.find(
              (d) => d.name.toLowerCase().trim() === normalizedSearchName,
            );
            return ds?.id;
          })
          .filter(Boolean);

        return dsIds;
      });
  });
});

Cypress.Commands.add("apiGetUserDetails", (options = {}) => {
  const { page = 1 } = options;

  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/organization-users`,
        headers: headers,
        qs: { page },
        log: false,
      })
      .then((response) => {
        expect(response.status).to.equal(200);
        return response;
      });
  });
});

/**
 * @tjType   userRole.update
 * @tjBlock  shared
 * @tjUsage  cy.apiUpdateUserRole(data.email, "builder")
 */
Cypress.Commands.add("apiUpdateUserRole", (email, role) => {
  return cy.apiGetUserDetails().then((response) => {
    const userId = response.body.users.find((u) => u.email === email).user_id;
    return cy.getAuthHeaders().then((headers) => {
      return cy
        .request({
          method: "PUT",
          url: `${Cypress.env("server_host")}/api/v2/group-permissions/role/user`,
          headers: headers,
          body: {
            newRole: role,
            userId: userId,
          },
        })
        .then((response) => {
          expect(response.status).to.equal(200);
        });
    });
  });
});

/**
 * @tjType   superAdmin.update
 * @tjBlock  shared
 * @tjUsage  cy.apiUpdateSuperAdmin(userId1)
 */
Cypress.Commands.add("apiUpdateSuperAdmin", (userId, userType = "instance") => {
  if (!userId) {
    throw new Error("userId is required to update user type");
  }

  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "PATCH",
        url: `${Cypress.env("server_host")}/api/users/user-type/instance`,
        headers: headers,
        body: {
          userId: userId,
          userType: userType,
        },
        log: false,
      })
      .then((response) => {
        expect(response.status).to.equal(200);
        Cypress.log({
          name: "Super Admin",
          message: `Updated user type to ${userType}`,
        });
      });
  });
});

/**
 * @tjType   granularPermission.create
 * @tjBlock  shared
 * @tjUsage  cy.apiCreateGranularPermission(groupName, `${groupName} perm`, 'folder', TIERS.viewItems, [folder.id], false)
 */
Cypress.Commands.add(
  "apiCreateGranularPermission",
  (
    groupName,
    name,
    resourceType = "app",
    permissions = {},
    resourcesToAdd = [],
    isAll = true,
  ) => {
    // Normalize resourcesToAdd to always be an array
    const normalizedResources = Array.isArray(resourcesToAdd)
      ? resourcesToAdd
      : [resourcesToAdd];

    const formatResources = (type, resources, isAll) => {
      if (isAll) return [];
      else if (type === "datasource") {
        return resources.map((id) => ({ dataSourceId: id }));
      } else if (
        resourceType === "folder" ||
        resourceType === "workflow_folder" ||
        resourceType === "module_folder" ||
        resourceType === "data_source_folder"
      ) {
        return resources.map((id) => ({ folderId: id }));
      }
      return resources.map((id) => ({ appId: id }));
    };

    const buildPermissionObject = (type, perms, formattedResources) => {
      if (type === "data_source") {
        return {
          action: {
            canUse: perms.canUse ?? true,
            canConfigure: perms.canConfigure ?? false,
          },
          resourcesToAdd: formattedResources,
        };
      }

      if (type === "data_source_folder") {
        return {
          canEditFolder: perms.canEditFolder ?? false,
          canEditApps: perms.canEditApps ?? false,
          canViewApps: perms.canViewApps ?? false,
          // Defaults true = unrestricted.
          canRunQuery: perms.canRunQuery ?? true,
          resourcesToAdd: formattedResources,
        };
      }

      if (
        type === "folder" ||
        type === "workflow_folder" ||
        type === "module_folder"
      ) {
        return {
          canEditFolder: perms.canEditFolder ?? true,
          canEditApps: perms.canEditApps ?? false,
          canViewApps: perms.canViewApps ?? false,
          resourcesToAdd: formattedResources,
        };
      }
      return {
        canEdit: perms.canEdit ?? false,
        canView: perms.canView ?? true,
        hideFromDashboard: perms.hideFromDashboard ?? false,
        canAccessDevelopment: perms.canAccessDevelopment ?? true,
        canAccessStaging: perms.canAccessStaging ?? true,
        canAccessProduction: perms.canAccessProduction ?? false,
        canAccessReleased: perms.canAccessReleased ?? true,
        resourcesToAdd: formattedResources,
      };
    };

    const buildRequestBody = (
      isEnterprise,
      name,
      type,
      groupId,
      isAll,
      permObj,
    ) => {
      const baseBody = { name, groupId, isAll };
      if (isEnterprise) {
        return {
          ...baseBody,
          type,
          createResourcePermissionObject: permObj,
        };
      }
      return {
        ...baseBody,
        type: "app",
        createAppsPermissionsObject: permObj,
      };
    };

    const sendRequest = (url, headers, body, resourceType, name) => {
      // failOnStatusCode:false so a rejection surfaces the server's message instead of Cypress' generic "status code was not 2xx" wall of headers.
      cy.request({
        method: "POST",
        url,
        headers,
        body,
        log: false,
        failOnStatusCode: false,
      }).then((res) => {
        expect(
          res.status,
          `Create ${resourceType} granular permission '${name}' -> ${JSON.stringify(res.body)}`,
        ).to.equal(201);
      });
    };

    cy.getAuthHeaders().then((headers) => {
      cy.apiGetGroupId(groupName).then((groupId) => {
        const isEnterprise = Cypress.env("environment") === "Enterprise";
        const typeMap = {
          app: { type: "app", endpoint: "app" },
          module: { type: "module", endpoint: "data-source" },
          // Workflow resources ride the app granular endpoint (there is no /granular-permissions/workflow route); the DTO's `type` is what the service dispatches on.
          workflow: { type: "workflow", endpoint: "app" },
          datasource: { type: "data_source", endpoint: "data-source" },
          folder: { type: "folder", endpoint: "folder" },
          workflow_folder: {
            type: "workflow_folder",
            endpoint: "workflow-folder",
          },
          module_folder: { type: "module_folder", endpoint: "module-folder" },
          data_source_folder: {
            type: "data_source_folder",
            endpoint: "data-source-folder",
          },
        };
        const { type, endpoint } = typeMap[resourceType] || typeMap.app;
        const url = isEnterprise
          ? `${Cypress.env("server_host")}/api/v2/group-permissions/${groupId}/granular-permissions/${endpoint}`
          : `${Cypress.env("server_host")}/api/v2/group-permissions/granular-permissions`;

        if (resourceType === "datasource" && !isAll) {
          cy.apiGetDatasourceIds(normalizedResources).then((dsIds) => {
            const formattedResources = formatResources(
              "datasource",
              dsIds,
              false,
            );
            const permissionObject = buildPermissionObject(
              type,
              permissions,
              formattedResources,
            );
            const body = buildRequestBody(
              isEnterprise,
              name,
              type,
              groupId,
              false,
              permissionObject,
            );
            sendRequest(url, headers, body, resourceType, name);
          });
        } else {
          const formattedResources = formatResources(
            resourceType,
            normalizedResources,
            isAll,
          );
          const permissionObject = buildPermissionObject(
            type,
            permissions,
            formattedResources,
          );
          const body = buildRequestBody(
            isEnterprise,
            name,
            type,
            groupId,
            isAll,
            permissionObject,
          );
          sendRequest(url, headers, body, resourceType, name);
        }
      });
    });
  },
);

/**
 * @tjType   granularPermission.delete
 * @tjBlock  shared
 * @tjUsage  cy.apiDeleteGranularPermission('builder', [R.itemGrantType, R.granularType])
 */
Cypress.Commands.add(
  "apiDeleteGranularPermission",
  (groupName, typesToDelete = []) => {
    cy.getAuthHeaders().then((headers) => {
      cy.apiGetGroupId(groupName).then((groupId) => {
        cy.request({
          method: "GET",
          url: `${Cypress.env("server_host")}/api/v2/group-permissions/${groupId}/granular-permissions`,
          headers,
          log: false,
        }).then((granularResponse) => {
          expect(granularResponse.status).to.equal(200);
          const granularPermissions = granularResponse.body;

          const permissionsToDelete = typesToDelete.length
            ? granularPermissions.filter((perm) =>
                typesToDelete.includes(perm.type),
              )
            : granularPermissions;

          permissionsToDelete.forEach((permission) => {
            const typeEndpointMap = {
              app: "app",
              workflow: "app",
              data_source: "data-source",
              folder: "folder",
              modules:"data-source",
              workflow_folder: "workflow-folder",
              module_folder: "module-folder",
              data_source_folder: "data-source-folder",
            };
            const endpoint = typeEndpointMap[permission.type] || "app";

            cy.request({
              method: "DELETE",
              url: `${Cypress.env("server_host")}/api/v2/group-permissions/granular-permissions/${endpoint}/${permission.id}`,
              headers,
              log: false,
            }).then((deleteResponse) => {
              expect(deleteResponse.status).to.equal(200);
              cy.log(
                `Deleted ${permission.type} granular permission: ${permission.name}`,
              );
            });
          });
        });
      });
    });
  },
);

/**
 * @tjType   allApps.delete
 * @tjBlock  shared
 * @tjUsage  cy.apiDeleteAllApps()
 */
Cypress.Commands.add("apiDeleteAllApps", () => {
  cy.getAuthHeaders().then((headers) => {
    cy.request({
      method: "GET",
      url: `${Cypress.env("server_host")}/api/apps`,
      headers,
      log: false,
    }).then((response) => {
      expect(response.status).to.equal(200);
      const apps = response.body.apps || [];
      const appIds = apps.map((app) => app.id);
      if (appIds.length > 0) {
        cy.wrap(appIds).each((id) => {
          cy.apiDeleteApp(id);
        });
      }
    });
  });
});

/**
 * @tjCmd   api · delete every workflow in the workspace via the REST API, mirroring apiDeleteAllApps
 * @tjUsage cy.apiDeleteAllWorkflows()
 * @tjType   allWorkflows.delete
 * @tjBlock  shared
 */
Cypress.Commands.add("apiDeleteAllWorkflows", () => {
  cy.getAuthHeaders().then((headers) => {
    cy.request({
      method: "GET",
      url: `${Cypress.env("server_host")}/api/apps?page=1&type=workflow`,
      headers,
      log: false,
    }).then((response) => {
      expect(response.status).to.equal(200);
      const workflows = response.body.apps || [];
      const workflowIds = workflows.map((workflow) => workflow.id);
      if (workflowIds.length > 0) {
        cy.wrap(workflowIds).each((id) => {
          cy.apiDeleteApp(id);
        });
      }
    });
  });
});

/**
 * @tjType   ssoConfig.update
 * @tjBlock  shared
 * @tjUsage  cy.apiUpdateSSOConfig(config)
 */
Cypress.Commands.add(
  "apiUpdateSSOConfig",
  (ssoConfig, level = "workspace", cachedHeaders = false) => {
    cy.getAuthHeaders(cachedHeaders).then((headers) => {
      const endpoints = {
        workspace: "/api/login-configs/organization-sso",
        instance: "/api/login-configs/instance-sso",
      };
      const url = `${Cypress.env("server_host")}${endpoints[level] || endpoints.workspace}`;

      cy.request({
        method: "PATCH",
        url: url,
        headers: headers,
        body: ssoConfig,
        log: false,
      }).then((response) => {
        expect(response.status).to.equal(200);
        cy.log("SSO configuration updated successfully.");
      });
    });
  },
);

/**
 * @tjType   ssoConfigId.get
 * @tjBlock  shared
 * @tjUsage  cy.getSsoConfigId("openid")
 */
Cypress.Commands.add(
  "getSsoConfigId",
  (ssoType, workspaceSlug = "my-workspace") => {
    cy.request(
      `${Cypress.env("server_host")}/api/login-configs/${workspaceSlug}/public`,
    ).then((response) => {
      const configSection = response.body.sso_configs[ssoType];
      return (
        configSection?.configs?.sso_config_id ||
        configSection?.config_id ||
        null
      );
    });
  },
);

Cypress.Commands.add(
  "getOktaAuthorizationCode",
  ({ username, password, clientId, redirectUri, oktaDomain }) => {
    // Step 1: Authenticate with Okta to get session token
    return cy
      .request({
        method: "POST",
        url: `https://${oktaDomain}/api/v1/authn`,
        body: { username, password },
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
      })
      .then((authnResp) => {
        expect(authnResp.body.status).to.eq("SUCCESS");
        const sessionToken = authnResp.body.sessionToken;
        Cypress.log({ message: "Okta session token obtained" });

        // Step 2: Exchange session token for authorization code
        const authorizeUrl =
          `https://${oktaDomain}/oauth2/v1/authorize` +
          `?client_id=${clientId}` +
          `&response_type=code` +
          `&scope=openid email profile groups` +
          `&redirect_uri=${encodeURIComponent(redirectUri)}` +
          `&state=teststate1` +
          `&nonce=randomvalue` +
          `&sessionToken=${sessionToken}`;

        return cy.request({
          method: "GET",
          url: authorizeUrl,
          followRedirect: false,
        });
      })
      .then((authResp) => {
        // Extract authorization code from redirect
        const redirectUrl = authResp.headers["location"];
        const params = new URL(redirectUrl).searchParams;
        const code = params.get("code");

        if (!code) {
          throw new Error("Authorization code not found in redirect URL");
        }

        Cypress.log({ message: "Authorization code obtained" });
        return code;
      });
  },
);

Cypress.Commands.add(
  "exchangeCodeForTokens",
  ({ code, clientId, clientSecret, redirectUri, oktaDomain }) => {
    return cy
      .request({
        method: "POST",
        url: `https://${oktaDomain}/oauth2/v1/token`,
        form: true,
        body: {
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
          client_id: clientId,
          client_secret: clientSecret,
        },
      })
      .then((tokenResp) => {
        expect(tokenResp.status).to.eq(200);
        Cypress.log({ message: "Tokens obtained successfully" });
        return tokenResp.body;
      });
  },
);

/**
 * @tjBlock  shared
 * @tjUsage  cy.oidcLogin(params)
 */
Cypress.Commands.add(
  "oidcLogin",
  ({
    username,
    password,
    redirectUri,
    clientId,
    clientSecret,
    oktaDomain,
    organizationId,
    redirectTo = "/",
    level = "workspace",
  }) => {
    cy.log(`Starting OIDC login flow (${level}-level)`);

    // Intercept sign-in request to inject organizationId and redirectTo
    cy.intercept("POST", "/api/oauth/sign-in/*", (req) => {
      if (!req.body.organizationId) {
        req.body.organizationId = organizationId;
      }
      if (!req.body.redirectTo) {
        req.body.redirectTo = redirectTo;
      }
      req.continue();
    }).as("oidcSignIn");

    // Build config URL based on level
    const WORKSPACE_OIDC_CONFIG_ID = "22f22523-7bc2-4134-891d-88bdfec073cd";
    const configUrl =
      level === "instance"
        ? `${Cypress.env("server_host")}/api/oauth/openid/configs`
        : `${Cypress.env("server_host")}/api/oauth/openid/configs/${WORKSPACE_OIDC_CONFIG_ID}`;

    cy.log(`Fetching OIDC config from: ${configUrl}`);

    // Fetch OIDC configuration
    cy.request({
      method: "GET",
      url: configUrl,
      headers: {
        Accept: "*/*",
        "Content-Type": "application/json",
      },
    }).then((configResp) => {
      expect(configResp.status).to.eq(200);

      const authorizationUrl = configResp.body.authorizationUrl;
      if (!authorizationUrl) {
        throw new Error("Authorization URL not found in OIDC config");
      }

      cy.log(`Authorization URL: ${authorizationUrl}`);

      // Get authorization code from Okta
      cy.getOktaAuthorizationCode({
        username,
        password,
        clientId,
        redirectUri,
        oktaDomain,
      }).then((authCode) => {
        // Exchange code for tokens
        cy.exchangeCodeForTokens({
          code: authCode,
          clientId,
          clientSecret,
          redirectUri,
          oktaDomain,
        }).then(() => {
          // Visit authorization URL to complete ToolJet login
          cy.log("Completing ToolJet login");
          cy.visit(authorizationUrl);
        });
      });
    });
  },
);

/**
 * @tjType   profile.update
 * @tjBlock  shared
 * @tjUsage  cy.apiUpdateProfile({ firstName: "The", lastName: "Developer" })
 */
Cypress.Commands.add("apiUpdateProfile", ({ firstName, lastName }) => {
  cy.getCookie("tj_auth_token").then((cookie) => {
    cy.request({
      method: "PATCH",
      url: `${Cypress.env("server_host")}/api/profile`,
      headers: {
        "Content-Type": "application/json",
        "Tj-Workspace-Id": Cypress.env("workspaceId"),
        Cookie: `tj_auth_token=${cookie.value}`,
      },
      body: {
        first_name: firstName,
        last_name: lastName,
      },
      failOnStatusCode: false,
    }).then((response) => {
      expect(response.status).to.eq(200);
      Cypress.log({
        name: "Profile updated",
        message: `Updated to ${firstName} ${lastName}`,
      });
    });
  });
});

/**
 * @tjType   allowSignUp.update
 * @tjBlock  shared
 * @tjUsage  cy.apiUpdateAllowSignUp(true, "organization")
 */
Cypress.Commands.add(
  "apiUpdateAllowSignUp",
  (state, scope = "instance", returnCached = false) => {
    cy.getAuthHeaders(returnCached).then((headers) => {
      cy.request({
        method: "PATCH",
        url: `${Cypress.env("server_host")}/api/login-configs/${scope}-general`,
        headers: headers,
        body: { enableSignUp: state },
      });
    });
  },
);
/**
 * @tjType   autoSso.update
 * @tjBlock  shared
 * @tjUsage  cy.apiUpdateAutoSSO(false, "organization")
 */
Cypress.Commands.add(
  "apiUpdateAutoSSO",
  (state, scope = "instance", returnCached = false) => {
    cy.getAuthHeaders(returnCached).then((headers) => {
      cy.request({
        method: "PATCH",
        url: `${Cypress.env("server_host")}/api/login-configs/${scope}-general`,
        headers: headers,
        body: { automaticSsoLogin: state },
      });
    });
  },
);

/**
 * @tjBlock  shared
 * @tjUsage  cy.apiFullUserOnboarding('QA', userEmail, 'builder', 'password', wsName)
 */
Cypress.Commands.add(
  "apiFullUserOnboarding",
  (
    userName,
    userEmail,
    userRole = "end-user",
    userPassword = "password",
    workspaceName = "My workspace",
    metaData = {},
    groups = [],
  ) => {
    let invitationToken, organizationToken;

    if (groups && groups.length > 0) {
      const groupArray = Array.isArray(groups) ? groups : [groups];
      const groupIds = [];

      return cy
        .wrap(groupArray)
        .each((groupName) => {
          return cy.apiGetGroupId(groupName).then((id) => {
            groupIds.push(id);
          });
        })
        .then(() => {
          return cy
            .apiUserInvite(userName, userEmail, userRole, metaData, groupIds)
            .then(() => {
              return performOnboarding(
                userEmail,
                userPassword,
                organizationToken,
              );
            });
        });
    } else {
      return cy
        .apiUserInvite(userName, userEmail, userRole, metaData, [])
        .then(() => {
          return performOnboarding(userEmail, userPassword, organizationToken);
        });
    }

    function performOnboarding(email, password, orgToken) {
      return cy
        .task("dbConnection", {
          dbconfig: Cypress.env("app_db"),
          sql: `
      SELECT ou.invitation_token
      FROM organization_users ou
      JOIN users u ON u.id = ou.user_id
      WHERE u.email='${email}'
      AND ou.invitation_token IS NOT NULL
      ORDER BY ou.created_at DESC
      LIMIT 1;`,
        })
        .then((resp) => {
          organizationToken = resp.rows[0]?.invitation_token;
          invitationToken = organizationToken;
          return cy.request({
            method: "POST",
            url: `${Cypress.env("server_host")}/api/onboarding/activate-account-with-token`,
            body: {
              email: email,
              password: password,
              organizationToken: organizationToken,
            },
            log: false,
          });
        })
        .then((activateResp) => {
          const setCookie = activateResp.headers["set-cookie"];
          let authToken = "";
          if (setCookie) {
            const found = setCookie.find((c) => c.startsWith("tj_auth_token="));
            if (found) {
              authToken = found.split("=")[1].split(";")[0];
            }
          }
          return cy
            .request({
              method: "POST",
              url: `${Cypress.env("server_host")}/api/onboarding/accept-invite`,
              headers: authToken
                ? { Cookie: `tj_auth_token=${authToken}` }
                : {},
              body: { token: organizationToken },
              log: false,
            })
            .then((acceptResp) => {
              expect(acceptResp.status).to.eq(201);
              Cypress.log({
                name: "User onboarding completed",
                message: `Accepted invite for ${email}`,
              });
              return acceptResp;
            });
        });
    }
  },
);

/**
 * @tjType   byGoogle.login
 * @tjBlock  shared
 * @tjUsage  cy.apiLoginByGoogle()
 */
Cypress.Commands.add(
  "apiLoginByGoogle",
  (defaultid = "/688f4b68-8c3b-41b2-aecb-1c1e9a112de1", state = "") => {
    cy.log("Starting basic Google SSO login approach");

    cy.request({
      method: "POST",
      url: "https://oauth2.googleapis.com/token",
      form: true,
      body: {
        grant_type: "refresh_token",
        client_id: Cypress.env("googleClientId"),
        client_secret: Cypress.env("googleClientSecret"),
        refresh_token: Cypress.env("googleRefreshToken"),
      },
    }).then(({ body }) => {
      const { access_token, id_token } = body;
      cy.log("Successfully obtained Google tokens");

      cy.request({
        method: "GET",
        url: "https://www.googleapis.com/oauth2/v3/userinfo",
        headers: { Authorization: `Bearer ${access_token}` },
      }).then(({ body: userInfo }) => {
        const baseUrl = Cypress.config("baseUrl") || "http://localhost:3000";
        const tooljetBase = `${baseUrl}/sso/google${defaultid}`;
        const hash = `id_token=${encodeURIComponent(id_token)}&state=${encodeURIComponent(state)}`;
        const fullUrl = `${tooljetBase}#${hash}`;

        cy.visit(fullUrl);
      });
    });
  },
);

/**
 * @tjType   folder.create
 * @tjBlock  shared
 * @tjUsage  cy.apiCreateFolder(folderName)
 */
Cypress.Commands.add(
  "apiCreateFolder",
  (folderName, folderType = "front-end") => {
    return cy.getAuthHeaders().then((headers) =>
      cy
        .request({
          method: "POST",
          url: `${Cypress.env("server_host")}/api/folders`,
          headers,
          body: { name: folderName, type: folderType },
        })
        .then((response) => {
          expect(response.status).to.equal(201);
          const folderId = response.body.id || response.body.folderId;
          Cypress.env("createdFolderId", folderId);
          return response.body;
        }),
    );
  },
);

Cypress.Commands.add(
  "apiDeleteFolder",
  (folderId = Cypress.env("createdFolderId")) => {
    cy.getAuthHeaders().then((headers) => {
      cy.request({
        method: "DELETE",
        url: `${Cypress.env("server_host")}/api/folders/${folderId}`,
        headers: headers,
      }).then((response) => {
        expect(response.status).to.equal(200);
      });
    });
  },
);

/**
 * @tjType   groupPermission.update
 * @tjBlock  shared
 * @tjUsage  cy.apiUpdateGroupPermission('builder', { [R.coarse.create]: false, [R.coarse.delete]: false })
 */
Cypress.Commands.add(
  "apiUpdateGroupPermission",
  (groupName, permissionPayload) => {
    return cy.apiGetGroupId(groupName).then((groupId) => {
      return cy.getAuthHeaders().then((headers) => {
        return cy
          .request({
            method: "PUT",
            url: `${Cypress.env("server_host")}/api/v2/group-permissions/${groupId}`,
            headers: headers,
            body: permissionPayload,
            log: false,
          })
          .then((response) => {
            expect(response.status).to.equal(200);
            return response.body;
          });
      });
    });
  },
);
const defaultEnvPermissionBody = {
  name: "Apps",
  isAll: true,
  actions: {
    canEdit: true,
    canView: false,
    hideFromDashboard: false,
    canAccessDevelopment: true,
    canAccessStaging: true,
    canAccessProduction: false,
    canAccessReleased: true,
  },
  resourcesToAdd: [],
  resourcesToDelete: [],
};

/**
 * @tjType   environmentPermission.update
 * @tjBlock  shared
 */
Cypress.Commands.add(
  "apiUpdateEnvironmentPermission",
  (groupName, bodyOverrides = {}, permissionName = "Apps") => {
    const requestBody = {
      ...defaultEnvPermissionBody,
      ...bodyOverrides,
      actions: {
        ...defaultEnvPermissionBody.actions,
        ...(bodyOverrides.actions || {}),
      },
    };

    return cy
      .apiGetGroupId(groupName)
      .then((groupId) => {
        return cy.getAuthHeaders().then((headers) => {
          return cy.request({
            method: "GET",
            url: `${Cypress.env("server_host")}/api/v2/group-permissions/${groupId}/granular-permissions`,
            headers,
          });
        });
      })
      .then((response) => {
        const permission = response.body.find(
          (gp) => gp.type === "app" && gp.name === permissionName,
        );

        expect(permission).to.exist;
        return permission.id;
      })
      .then((permissionId) => {
        return cy.getAuthHeaders().then((headers) => {
          return cy.request({
            method: "PUT",
            url: `${Cypress.env("server_host")}/api/v2/group-permissions/granular-permissions/app/${permissionId}`,
            headers,
            body: requestBody,
          });
        });
      })
      .then((response) => {
        expect(response.status).to.eq(200);
        return response.body;
      });
  },
);

/**
 * @tjType   authHeaders.get
 * @tjBlock  shared
 * @tjUsage  cy.getAuthHeaders()
 */
Cypress.Commands.add("getAuthHeaders", (returnCached = false) => {
  let headers = {};
  if (returnCached) {
    return returnCached;
  } else {
    cy.getCookie("tj_auth_token").then((cookie) => {
      headers = {
        "Tj-Workspace-Id": Cypress.env("workspaceId"),
        Cookie: `tj_auth_token=${cookie.value}`,
      };
      Cypress.env("authHeaders", headers);
      return headers;
    });
  }
});

/**
 * @tjType   userIdByEmail.get
 * @tjBlock  shared
 */
Cypress.Commands.add("getUserIdByEmail", (email, idType = "organization") => {
  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/organization-users`,
        headers: headers,
        log: false,
      })
      .then((response) => {
        expect(response.status).to.equal(200);
        const user = response.body.users.find((u) => u.email === email);

        if (!user) {
          throw new Error(`User with email ${email} not found`);
        }
        return idType === "user" ? user.user_id : user.id;
      });
  });
});

/**
 * @tjBlock  shared
 * @tjUsage  cy.apiBulkUploadUsers(generateBulkUsersCSV(50, "end-user", "cloudeu"))
 */
Cypress.Commands.add(
  "apiBulkUploadUsers",
  (csvContent, fileName = "users_upload.csv") => {
    const blob = new Blob([csvContent], { type: "text/csv" });
    const formData = new FormData();
    formData.append("file", blob, fileName);

    return cy.getAuthHeaders().then((headers) => {
      return cy
        .request({
          method: "POST",
          url: `${Cypress.env("server_host")}/api/organization-users/upload-csv`,
          headers: headers,
          body: formData,
          failOnStatusCode: false,
        })
        .then((response) => {
          return response;
        });
    });
  },
);

/**
 * @tjType   license.update
 * @tjBlock  shared
 * @tjUsage  cy.apiUpdateLicense("valid")
 */
Cypress.Commands.add("apiUpdateLicense", (keyType = "valid") => {
  const licenseKey = Cypress.env("license_keys")[keyType];

  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "PATCH",
        url: `${Cypress.env("server_host")}/api/license`,
        headers: headers,
        body: { key: licenseKey },
      })
      .then((response) => {
        expect(response.status).to.equal(200);
        Cypress.log({
          name: "apiUpdateLicense",
          displayName: `LICENSE UPDATED : ${keyType}`,
        });
        return response.body;
      });
  });
});

/**
 * @tjType   workspace.archive
 * @tjBlock  shared
 * @tjUsage  cy.apiArchiveWorkspace(workspaceId)
 */
Cypress.Commands.add("apiArchiveWorkspace", (workspaceId) => {
  if (!workspaceId) {
    throw new Error("Workspace ID is required to archive workspace");
  }

  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "PATCH",
        url: `${Cypress.env("server_host")}/api/organizations/archive/${workspaceId}`,
        headers: headers,
        body: { status: "archived" },
      })
      .then((response) => {
        expect(response.status).to.equal(200);
        Cypress.log({
          name: "apiArchiveWorkspace",
          displayName: `WORKSPACE ARCHIVED : ${workspaceId}`,
        });
        return response.body;
      });
  });
});
/**
 * @tjType   smtp.configure
 * @tjBlock  shared
 * @tjUsage  cy.apiConfigureSmtp(smtpConfig)
 */
Cypress.Commands.add("apiConfigureSmtp", (smtpBody) => {
  return cy.getAuthHeaders().then((headers) => {
    cy.request({
      method: "PATCH",
      url: `${Cypress.env("server_host")}/api/smtp/status`,
      headers: headers,
      body: { smtpEnabled: smtpBody.smtpEnabled },
      log: false,
    }).then((response) => {
      expect(response.status).to.equal(200);
    });
    return cy
      .request({
        method: "PATCH",
        url: `${Cypress.env("server_host")}/api/smtp`,
        headers: headers,
        body: smtpBody,
        log: false,
      })
      .then((response) => {
        expect(response.status).to.equal(200);
        Cypress.log({
          name: "apiConfigureSmtp",
          displayName: "SMTP CONFIGURED",
        });
        return response.body;
      });
  });
});

/**
 * @tjType   workspaceIDs.get
 * @tjBlock  shared
 * @tjUsage  cy.apiGetWorkspaceIDs()
 */
Cypress.Commands.add(
  "apiGetWorkspaceIDs",
  (parameters = "?status=active", cacheHeaders = false) => {
    cy.getAuthHeaders().then((headers) => {
      return cy
        .request({
          method: "GET",
          url: `${Cypress.env("server_host")}/api/organizations${parameters}`,
          headers: headers,
          body: {},
          log: false,
        })
        .then((response) => {
          expect(response.status).to.equal(200);
          Cypress.log({
            name: "Get Workspace IDs",
            message: ` ${parameters}`,
          });
          // Cypress.env("workspaceId", response.body.organization_id);
          return response.body.organizations;
        });
    });
  },
);

/**
 * @tjType   whiteLabeling.update
 * @tjBlock  shared
 * @tjUsage  cy.apiUpdateWhiteLabeling(whiteLabelConfig, workspaceId)
 */
Cypress.Commands.add("apiUpdateWhiteLabeling", (whiteLabelConfig, organizationId = Cypress.env("workspaceId")) => {
  const scope = Cypress.env("environment") === "Cloud" ? `/${organizationId}` : "";
  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "PUT",
        url: `${Cypress.env("server_host")}/api/white-labelling${scope}`,
        headers: headers,
        body: whiteLabelConfig,
        log: false,
      })
      .then((response) => {
        expect(response.status).to.equal(200);
        Cypress.log({
          name: "apiUpdateWhiteLabeling",
          displayName: "WHITE LABELING UPDATED",
        });
        return response.body;
      });
  });
});

/**
 * @tjType   allWorkspaces.delete
 * @tjBlock  shared
 * @tjUsage  cy.apiDeleteAllWorkspaces()
 */
Cypress.Commands.add("apiDeleteAllWorkspaces", () => {
  cy.apiGetWorkspaceIDs().then((ids) => {
    ids.forEach((org) => {
      cy.log(`Getting workspace: ${org.slug}`);
      if (org.slug !== "my-workspace") {
        cy.apiArchiveWorkspace(org.id);
      } else {
        Cypress.env("workspaceId", org.id);
      }
    });
  });
});

Cypress.Commands.add("apiGetDefaultWorkspace", () => {
  return cy.apiGetWorkspaceIDs().then((workspaces) => {
    const defaultWorkspace = workspaces.find((ws) => ws.is_default);
    if (!defaultWorkspace) {
      throw new Error("No default workspace found");
    }
    return defaultWorkspace;
  });
});

/**
 * @tjType   llmKey.update
 * @tjBlock  shared
 * @tjUsage  cy.apiUpdateLLMKey(`sk-ant-${Date.now()}`, "byok", false, { workspaceId, provider: "anthropic" })
 */
Cypress.Commands.add(
  "apiUpdateLLMKey",
  (
    apikey = "",
    licenseType = "selfhostai",
    useEnvironmentConfig = false,
    { workspaceId, provider, expectedStatus = 200 } = {},
  ) => {
    return cy.getAuthHeaders().then((headers) => {
      return cy
        .request({
          method: "PATCH",
          url: `${Cypress.env("server_host")}/api/ai/update-key`,
          headers: workspaceId
            ? { ...headers, "Tj-Workspace-Id": workspaceId }
            : headers,
          body: {
            apikey: apikey,
            licenseType: licenseType,
            useEnvironmentConfig: useEnvironmentConfig,
            ...(provider && { provider }),
          },
          failOnStatusCode: expectedStatus === 200,
        })
        .then((response) => {
          expect(response.status).to.equal(expectedStatus);
          Cypress.log({
            name: "apiUpdateKey",
            displayName: `AI KEY UPDATED : ${licenseType}`,
          });
          return response.body;
        });
    });
  },
);

/**
 * @tjType   allModules.delete
 * @tjBlock  shared
 * @tjUsage  cy.apiDeleteAllModules()
 */
Cypress.Commands.add("apiDeleteAllModules", () => {
  cy.getAuthHeaders().then((headers) => {
    cy.request({
      method: "GET",
      url: `${Cypress.env("server_host")}/api/apps?page=1&folder=&searchKey=&type=module`,
      headers,
      log: false,
    }).then((response) => {
      expect(response.status).to.equal(200);
      const modules = response.body.apps || [];
      if (modules.length > 0) {
        cy.wrap(modules).each((module) => {
          cy.request({
            method: "DELETE",
            url: `${Cypress.env("server_host")}/api/modules/${module.id}`,
            headers,
            log: false,
          }).then((deleteResponse) => {
            expect(deleteResponse.status).to.equal(200);
          });
        });
      }
    });
  });
});

Cypress.Commands.add("apiCreateModuleFolder", (folderName) => {
  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/folders`,
        headers,
        body: { name: folderName, type: "module" },
        log: false,
      })
      .then((response) => {
        expect(response.status).to.equal(201);
        return response.body;
      });
  });
});

Cypress.Commands.add("apiGetModuleFolderId", (folderName) => {
  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/folder-apps?searchKey=&type=module`,
        headers,
        log: false,
      })
      .then((response) => {
        expect(response.status).to.equal(200);
        const folder = response.body.folders.find((f) => f.name === folderName);
        if (!folder) throw new Error(`Module folder with name ${folderName} not found`);
        return folder.id;
      });
  });
});

Cypress.Commands.add("apiRenameFolder", (folderId, newName) => {
  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "PUT",
        url: `${Cypress.env("server_host")}/api/folders/${folderId}`,
        headers,
        body: { name: newName },
        log: false,
      })
      .then((response) => {
        expect(response.status).to.equal(200);
        return response.body;
      });
  });
});

Cypress.Commands.add("apiAddModuleToFolder", (moduleId, folderId) => {
  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/folder-apps`,
        headers,
        body: { app_id: moduleId, folder_id: folderId },
        log: false,
      })
      .then((response) => {
        expect(response.status).to.equal(201);
        return response.body;
      });
  });
});

Cypress.Commands.add("apiRemoveModuleFromFolder", (moduleId, folderId) => {
  return cy.getAuthHeaders().then((headers) => {
    return cy.request({
      method: "PUT",
      url: `${Cypress.env("server_host")}/api/folder-apps/${folderId}`,
      headers,
      body: { app_id: moduleId },
      log: false,
    });
  });
});

const createFolderOfType = (folderName, folderType) =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/folders`,
        headers,
        body: { name: folderName, type: folderType },
      })
      .then((response) => {
        expect(response.status, `Create ${folderType} folder '${folderName}'`).to.equal(201);
        return response.body;
      }),
  );

const getFolderIdOfType = (folderName, appType) =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/folder-apps?searchKey=&type=${appType}`,
        headers,
        log: false,
      })
      .then((response) => {
        expect(response.status).to.equal(200);
        const folder = (response.body.folders || []).find((f) => f.name === folderName);
        if (!folder) throw new Error(`${appType} folder with name ${folderName} not found`);
        return folder.id;
      }),
  );

const addAppIdToFolder = (appId, folderId) =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/folder-apps`,
        headers,
        body: { app_id: appId, folder_id: folderId },
        log: false,
        failOnStatusCode: false,
      })
      .then((response) => {
        expect(
          response.status,
          `Add app ${appId} to folder ${folderId} -> ${JSON.stringify(response.body)}`,
        ).to.equal(201);
        return response.body;
      }),
  );

const removeAppIdFromFolder = (appId, folderId) =>
  cy.getAuthHeaders().then((headers) =>
    cy.request({
      method: "PUT",
      url: `${Cypress.env("server_host")}/api/folder-apps/${folderId}`,
      headers,
      body: { app_id: appId },
      log: false,
    }),
  );

/**
 * @tjType   appFolder.create
 * @tjBlock  shared
 * @tjUsage  cy.apiCreateAppFolder(folderName)
 */
Cypress.Commands.add("apiCreateAppFolder", (folderName) =>
  createFolderOfType(folderName, "front-end"),
);

/**
 * @tjType   appFolderId.get
 * @tjBlock  shared
 * @tjUsage  cy.apiGetAppFolderId(`beta ${testId}`)
 */
Cypress.Commands.add("apiGetAppFolderId", (folderName) =>
  getFolderIdOfType(folderName, "front-end"),
);

// Argument order is (folderId, appId) — the signature this command has always had, kept so existing callers are unaffected.
/**
 * @tjType   appToFolder.add
 * @tjBlock  shared
 * @tjUsage  cy.apiAddAppToFolder(folderId, appId)
 */
Cypress.Commands.add("apiAddAppToFolder", (folderId, appId) =>
  addAppIdToFolder(appId, folderId),
);

/**
 * @tjType   app.remove
 * @tjBlock  shared
 * @tjUsage  cy.apiRemoveAppFromFolder(appIds.removed, folder.id)
 */
Cypress.Commands.add("apiRemoveAppFromFolder", (appId, folderId) =>
  removeAppIdFromFolder(appId, folderId),
);

/**
 * @tjBlock  shared
 * @tjUsage  cy.apiBulkAddAppsToFolder(dest.id, bulkIds)
 */
Cypress.Commands.add("apiBulkAddAppsToFolder", (folderId, appIds = []) =>
  cy.getAuthHeaders().then((headers) =>
    cy
      .request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/folder-apps`,
        headers,
        body: { app_ids: appIds, folder_id: folderId },
        log: false,
        failOnStatusCode: false,
      })
      .then((response) => {
        expect(
          response.status,
          `Bulk add ${appIds.length} apps to folder ${folderId} -> ${JSON.stringify(response.body)}`,
        ).to.equal(201);
        return response.body;
      }),
  ),
);

Cypress.Commands.add("apiCreateWorkflowFolder", (folderName) =>
  createFolderOfType(folderName, "workflow"),
);

Cypress.Commands.add("apiGetWorkflowFolderId", (folderName) =>
  getFolderIdOfType(folderName, "workflow"),
);

Cypress.Commands.add("apiAddWorkflowToFolder", (workflowId, folderId) =>
  addAppIdToFolder(workflowId, folderId),
);

Cypress.Commands.add("apiRemoveWorkflowFromFolder", (workflowId, folderId) =>
  removeAppIdFromFolder(workflowId, folderId),
);

const dataSourceFolderUrl = (path, branchId) => {
  const url = `${Cypress.env("server_host")}/api/folder-data-sources${path}`;
  return branchId
    ? `${url}${url.includes("?") ? "&" : "?"}branch_id=${branchId}`
    : url;
};

/**
 * @tjType   dataSourceFolder.create
 * @tjBlock  shared
 * @tjUsage  cy.apiCreateDataSourceFolder(folderName)
 */
Cypress.Commands.add("apiCreateDataSourceFolder", (folderName) => {
  return cy.apiCreateFolder(folderName, "data_source");
});

Cypress.Commands.add(
  "apiGetDataSourceFolders",
  (searchKey = "", { branchId = null } = {}) => {
    return cy.getAuthHeaders().then((headers) => {
      return cy
        .request({
          method: "GET",
          url: dataSourceFolderUrl(
            `?searchKey=${encodeURIComponent(searchKey)}`,
            branchId,
          ),
          headers,
          log: false,
        })
        .then((response) => {
          expect(response.status).to.equal(200);
          return response.body.folders ?? [];
        });
    });
  },
);

/**
 * @tjType   dataSourceFolderId.get
 * @tjBlock  shared
 * @tjUsage  cy.apiGetDataSourceFolderId(folderName)
 */
Cypress.Commands.add("apiGetDataSourceFolderId", (folderName) => {
  return cy.apiGetDataSourceFolders().then((folders) => {
    const folder = folders.find((f) => f.name === folderName);
    if (!folder)
      throw new Error(`Data source folder with name ${folderName} not found`);
    return folder.id;
  });
});

/**
 * @tjType   dataSourceIds.get
 * @tjBlock  shared
 * @tjUsage  cy.apiGetDataSourceIdsInFolder(alphaFolder.id)
 */
Cypress.Commands.add("apiGetDataSourceIdsInFolder", (folderId) => {
  return cy.apiGetDataSourceFolders().then((folders) => {
    const folder = folders.find((f) => f.id === folderId);
    return (folder?.folder_data_sources ?? []).map((m) => m.data_source_id);
  });
});

/**
 * @tjType   dataSourceToFolder.add
 * @tjBlock  shared
 * @tjUsage  cy.apiAddDataSourceToFolder(dataSourceId, folderId)
 */
Cypress.Commands.add(
  "apiAddDataSourceToFolder",
  (dataSourceId, folderId, { branchId = null, failOnStatusCode = false } = {}) => {
    return cy.getAuthHeaders().then((headers) => {
      return cy.request({
        method: "POST",
        url: dataSourceFolderUrl("", branchId),
        headers,
        body: { folder_id: folderId, data_source_id: dataSourceId },
        failOnStatusCode,
        log: false,
      });
    });
  },
);

// Bulk variant — a DIFFERENT request body from the single move.
Cypress.Commands.add(
  "apiBulkAddDataSourcesToFolder",
  (dataSourceIds = [], folderId, { branchId = null, failOnStatusCode = false } = {}) => {
    return cy.getAuthHeaders().then((headers) => {
      return cy.request({
        method: "POST",
        url: dataSourceFolderUrl("", branchId),
        headers,
        body: { folder_id: folderId, data_source_ids: dataSourceIds },
        failOnStatusCode,
        log: false,
      });
    });
  },
);

// PUT, not DELETE — removes one data source from a folder on this branch.
/**
 * @tjType   dataSource.remove
 * @tjBlock  shared
 * @tjUsage  cy.apiRemoveDataSourceFromFolder(id, folderId)
 */
Cypress.Commands.add(
  "apiRemoveDataSourceFromFolder",
  (dataSourceId, folderId, { branchId = null, failOnStatusCode = false } = {}) => {
    return cy.getAuthHeaders().then((headers) => {
      return cy.request({
        method: "PUT",
        url: dataSourceFolderUrl(`/${folderId}`, branchId),
        headers,
        body: { data_source_id: dataSourceId },
        failOnStatusCode,
        log: false,
      });
    });
  },
);

/**
 * @tjType   globalDataSource.create
 * @tjBlock  shared
 * @tjUsage  cy.apiCreateGlobalDataSource(dataSourceName)
 */
Cypress.Commands.add("apiCreateGlobalDataSource", (dataSourceName) => {
  cy.apiCreateDataSource(
    `${Cypress.env("server_host")}/api/data-sources`,
    dataSourceName,
    "restapi",
    [
      { key: "url", value: "https://example.com" },
      { key: "auth_type", value: "none" },
    ],
  );
  return cy.then(() => Cypress.env(`${dataSourceName}-dataSource-id`));
});

/**
 * @tjType   user.remove
 * @tjBlock  shared
 * @tjUsage  cy.apiRemoveUserFromGroup(id, ctx.userEmail)
 */
Cypress.Commands.add("apiRemoveUserFromGroup", (groupId, email) => {
  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/v2/group-permissions/${groupId}/users`,
        headers,
        log: false,
      })
      .then((response) => {
        expect(response.status).to.equal(200);
        const groupUser = response.body.find((gu) => gu.user?.email === email);
        if (!groupUser) throw new Error(`User ${email} not found in group ${groupId}`);
        return cy.request({
          method: "DELETE",
          url: `${Cypress.env("server_host")}/api/v2/group-permissions/users/${groupUser.id}`,
          headers,
          log: false,
        });
      });
  });
});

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

Cypress.Commands.add("apiGetEditingVersionId", (appId, branchId = null) => {
  return cy.getAuthHeaders().then((headers) => {
    const reqHeaders = branchId ? { ...headers, "x-branch-id": branchId } : headers;
    return cy
      .request({
        method: "GET",
        url: `${Cypress.env("server_host")}/api/apps/${appId}`,
        headers: reqHeaders,
      })
      .then((res) => {
        expect(res.status, `GET /api/apps/${appId}`).to.equal(200);
        const versionId = res.body.editing_version?.id;
        expect(versionId, "editing_version.id present").to.be.a("string");
        Cypress.log({
          message: `[gitSync] Editing version ID for app ${appId}: ${versionId}`,
        });
        return versionId;
      });
  });
});

Cypress.Commands.add("apiCreateAppVersion", (appId, versionName, versionFromId, branchId = null) => {
  return cy.getAuthHeaders().then((headers) => {
    const reqHeaders = branchId ? { ...headers, "x-branch-id": branchId } : headers;
    return cy
      .request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/apps/${appId}/versions`,
        headers: reqHeaders,
        body: { versionName, versionFromId },
      })
      .then((res) => {
        expect(res.status, `Create version '${versionName}'`).to.be.oneOf([200, 201]);
        const version = res.body?.version || res.body;
        if (res.body?.enqueued) {
          return waitForQueuedVersion(appId, versionName, reqHeaders);
        }
        expect(version?.id, "new version id").to.be.a("string");
        Cypress.log({ message: `[gitSync] Version '${versionName}' created (id: ${version.id})` });
        return version;
      });
  });
});

// EE queues version creation (#18243) and a WORKER=true process creates it later.
const waitForQueuedVersion = (appId, versionName, headers, attempt = 0) => {
  return cy
    .request({
      method: "GET",
      url: `${Cypress.env("server_host")}/api/apps/${appId}/versions`,
      headers,
    })
    .then((res) => {
      const version = (res.body?.versions || []).find((v) => v.name === versionName);
      if (version) {
        Cypress.log({ message: `[gitSync] Queued version '${versionName}' created (id: ${version.id})` });
        return version;
      }
      expect(attempt, `queued version '${versionName}' created within 60s (needs WORKER=true)`).to.be.lessThan(60);
      cy.wait(1000);
      return waitForQueuedVersion(appId, versionName, headers, attempt + 1);
    });
};

// Publishes the existing draft in place (PUT); branching does not allow a second draft.
Cypress.Commands.add("apiSaveAppVersion", (appId, versionId, versionName, branchId = null) => {
  return cy.getAuthHeaders().then((headers) => {
    const reqHeaders = branchId ? { ...headers, "x-branch-id": branchId } : headers;
    return cy
      .request({
        method: "PUT",
        url: `${Cypress.env("server_host")}/api/v2/apps/${appId}/versions/${versionId}`,
        headers: reqHeaders,
        body: { name: versionName, status: "PUBLISHED" },
      })
      .then((res) => {
        expect(res.status, `Save version '${versionName}'`).to.be.oneOf([200, 201, 204]);
        Cypress.log({
          message: `[gitSync] Version ${versionId} saved as '${versionName}' (PUBLISHED)`,
        });
        // The PUT endpoint returns an empty body on 204; return a minimal version object.
        return { id: versionId, name: versionName };
      });
  });
});

Cypress.Commands.add(
  "apiUpdateComponentLayout",
  (appId, versionId, pageId, componentId, newLayout) => {
    return cy.getAuthHeaders().then((headers) =>
      cy
        .request({
          method: "PUT",
          url: `${Cypress.env("server_host")}/api/v2/apps/${appId}/versions/${versionId}/components/layout`,
          headers,
          body: {
            is_user_switched_version: false,
            pageId,
            diff: {
              [componentId]: {
                layouts: {
                  desktop: newLayout,
                },
              },
            },
          },
        })
        .then((res) => {
          expect(res.status, "Update component layout").to.be.oneOf([
            200, 204,
          ]);
          Cypress.log({
            message: `[gitSync] Component ${componentId} layout updated → ${JSON.stringify(newLayout)}`,
          });
        }),
    );
  },
);

Cypress.Commands.add("apiCreatePage", (appId, versionId, pageName, pageId, index = 1) => {
  return cy.getAuthHeaders().then((headers) => {
    const handle = pageName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return cy
      .request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/v2/apps/${appId}/versions/${versionId}/pages`,
        headers,
        body: { id: pageId, name: pageName, handle, index },
      })
      .then((res) => {
        expect(res.status, `POST pages (${pageName})`).to.be.oneOf([200, 201, 204]);
        Cypress.log({ message: `[lifecycle] Created page '${pageName}' (id: ${pageId})` });
      });
  });
});

Cypress.Commands.add("apiDeletePage", (appId, versionId, pageId) => {
  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "DELETE",
        url: `${Cypress.env("server_host")}/api/v2/apps/${appId}/versions/${versionId}/pages`,
        headers,
        body: { pageId, deleteAssociatedPages: true },
      })
      .then((res) => {
        expect(res.status, `DELETE page ${pageId}`).to.be.oneOf([200, 201, 204]);
        Cypress.log({ message: `[lifecycle] Deleted page ${pageId}` });
      });
  });
});

Cypress.Commands.add("apiCreateQuery", (dataSourceId, versionId, queryName, kind = "restapi", options = {}) => {
  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "POST",
        url: `${Cypress.env("server_host")}/api/data-queries/data-sources/${dataSourceId}/versions/${versionId}`,
        headers,
        body: { name: queryName, kind, options, app_version_id: versionId },
      })
      .then((res) => {
        expect(res.status, `POST data-query (${queryName})`).to.be.oneOf([200, 201]);
        Cypress.log({ message: `[lifecycle] Created query '${queryName}': ${res.body?.id}` });
        return res.body;
      });
  });
});

Cypress.Commands.add("apiDeleteQuery", (queryId, versionId) => {
  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "DELETE",
        url: `${Cypress.env("server_host")}/api/data-queries/${queryId}/versions/${versionId}`,
        headers,
      })
      .then((res) => {
        expect(res.status, `DELETE data-query ${queryId}`).to.be.oneOf([200, 201, 204]);
        Cypress.log({ message: `[lifecycle] Deleted query ${queryId}` });
      });
  });
});

Cypress.Commands.add("apiDeleteComponent", (appId, versionId, componentId, pageId) => {
  return cy.getAuthHeaders().then((headers) => {
    return cy
      .request({
        method: "DELETE",
        url: `${Cypress.env("server_host")}/api/v2/apps/${appId}/versions/${versionId}/components`,
        headers,
        body: {
          diff: [componentId],
          pageId,
          is_user_switched_version: false,
        },
      })
      .then((res) => {
        expect(res.status, `DELETE component ${componentId}`).to.be.oneOf([200, 201, 204]);
        Cypress.log({ message: `[lifecycle] Deleted component ${componentId} from page ${pageId}` });
      });
  });
});
