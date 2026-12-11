// Needs the server started with SCIM_ENABLED=true and SCIM_HEADER_AUTH_TOKEN,
// and the same token in the Cypress env as scimToken.
const scimToken = () => Cypress.env("scimToken");
const userSchema = "urn:ietf:params:scim:schemas:core:2.0:User";
const groupSchema = "urn:ietf:params:scim:schemas:core:2.0:Group";
const patchSchema = "urn:ietf:params:scim:api:messages:2.0:PatchOp";

const scim = (method, path, body, authorization = `Bearer ${scimToken()}`) =>
  cy.request({
    method,
    url: `${Cypress.env("server_host")}/api/scim/v2/${path}`,
    headers: {
      ...(authorization ? { Authorization: authorization } : {}),
      "Content-Type": "application/scim+json",
    },
    body,
    failOnStatusCode: false,
  });

const data = {};

describe("SCIM API", () => {
  beforeEach(() => {
    const stamp = Date.now();
    data.userName = `scim-${stamp}@example.com`;
    data.groupName = `scim-group-${stamp}`;
  });

  it("should create, read, update and deactivate a user over SCIM [ATC-01]", () => {
    scim("POST", "Users", {
      schemas: [userSchema],
      userName: data.userName,
      name: { givenName: "Scim", familyName: "User" },
      emails: [{ value: data.userName, primary: true }],
      active: true,
    }).then((res) => {
      expect(res.status).to.eq(201);
      expect(res.body.userName).to.eq(data.userName);
      data.userId = res.body.id;
    });

    cy.then(() => scim("GET", `Users/${data.userId}`)).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.userName).to.eq(data.userName);
    });
    scim("GET", `Users?filter=${encodeURIComponent(`userName eq "${data.userName}"`)}`).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.totalResults).to.eq(1);
    });

    cy.then(() =>
      scim("PATCH", `Users/${data.userId}`, {
        schemas: [patchSchema],
        Operations: [{ op: "replace", path: "name.givenName", value: "Renamed" }],
      })
    ).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.name.givenName).to.eq("Renamed");
    });

    cy.then(() =>
      scim("PATCH", `Users/${data.userId}`, {
        schemas: [patchSchema],
        Operations: [{ op: "replace", path: "active", value: false }],
      })
    ).then((res) => {
      expect(res.status).to.eq(200);
      expect(res.body.active).to.eq(false);
    });

    cy.then(() => scim("DELETE", `Users/${data.userId}`)).its("status").should("eq", 204);
  });

  it("should create a group, add and remove a member and delete it over SCIM [ATC-02]", () => {
    scim("POST", "Users", {
      schemas: [userSchema],
      userName: data.userName,
      name: { givenName: "Scim", familyName: "Member" },
      emails: [{ value: data.userName, primary: true }],
      active: true,
    }).then((res) => {
      expect(res.status).to.eq(201);
      data.userId = res.body.id;
    });

    scim("POST", "Groups", { schemas: [groupSchema], displayName: data.groupName, members: [] }).then((res) => {
      expect(res.status).to.eq(201);
      expect(res.body.displayName).to.eq(data.groupName);
      data.groupId = res.body.id;
    });

    cy.then(() =>
      scim("PATCH", `Groups/${data.groupId}`, {
        schemas: [patchSchema],
        Operations: [{ op: "add", path: "members", value: [{ value: data.userId }] }],
      })
    ).its("status").should("be.oneOf", [200, 204]);
    cy.then(() => scim("GET", `Groups/${data.groupId}`)).then((res) => {
      expect(res.status).to.eq(200);
      expect((res.body.members || []).map((m) => m.value)).to.include(data.userId);
    });

    cy.then(() =>
      scim("PATCH", `Groups/${data.groupId}`, {
        schemas: [patchSchema],
        Operations: [{ op: "remove", path: `members[value eq "${data.userId}"]` }],
      })
    ).its("status").should("be.oneOf", [200, 204]);
    cy.then(() => scim("GET", `Groups/${data.groupId}`)).then((res) => {
      expect((res.body.members || []).map((m) => m.value)).to.not.include(data.userId);
    });

    cy.then(() => scim("DELETE", `Groups/${data.groupId}`)).its("status").should("eq", 204);
    cy.then(() => scim("GET", `Groups/${data.groupId}`)).its("status").should("eq", 404);
    cy.then(() => scim("DELETE", `Users/${data.userId}`));
  });

  it("should refuse requests with no auth header, a wrong token or wrong basic credentials [ATC-03]", () => {
    scim("GET", "Users", undefined, null).then((res) => {
      expect(res.status).to.eq(401);
      expect(JSON.stringify(res.body)).to.include("Missing Authorization header");
    });
    scim("GET", "Users", undefined, "Bearer not-the-token").then((res) => {
      expect(res.status).to.eq(401);
      expect(JSON.stringify(res.body)).to.include("Invalid token");
    });
    scim("GET", "Users", undefined, `Basic ${btoa("nobody:wrong")}`).then((res) => {
      expect(res.status).to.eq(401);
      expect(JSON.stringify(res.body)).to.include("Invalid Basic credentials");
    });
    scim("POST", "Users", { schemas: [userSchema], userName: data.userName }, "Bearer not-the-token")
      .its("status")
      .should("eq", 401);
  });

  it("should refuse SCIM when the licence has expired [ATC-04]", () => {
    cy.apiLogin();
    cy.apiUpdateLicense("expired");
    scim("GET", "Users").its("status").should("eq", 451);
    cy.apiUpdateLicense("valid");
  });
});
