/**
 * Makes a GitHub App installation token for the git-sync specs.
 *
 * The specs call the GitHub API (branches, refs, tags, pull requests) on the
 * test repository. Instead of a personal access token that expires, they use
 * a short-lived installation token made from the GitHub App credentials that
 * are already in the Cypress env (GITHUB_APP_ID, GITHUB_APP_INSTALLATION_ID,
 * GITHUB_PRIVATE_KEY). Tokens last one hour; the cached token is reused and
 * made again when less than 10 minutes remain.
 */

const crypto = require("crypto");
const https = require("https");

const REFRESH_MARGIN_MS = 10 * 60 * 1000;
let cached = null; // { key, token, expiresAt }

const base64url = (input) =>
  Buffer.from(input)
    .toString("base64")
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

// Secrets often store the PEM with literal "\n" sequences.
const normalizeKey = (privateKey) => String(privateKey).replace(/\\n/g, "\n");

const makeAppJwt = (appId, privateKey) => {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64url(
    JSON.stringify({ iat: now - 60, exp: now + 540, iss: String(appId) })
  );
  const signature = crypto
    .createSign("RSA-SHA256")
    .update(`${header}.${payload}`)
    .sign(normalizeKey(privateKey), "base64")
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
  return `${header}.${payload}.${signature}`;
};

const requestInstallationToken = (jwt, installationId) =>
  new Promise((resolve, reject) => {
    const req = https.request(
      {
        method: "POST",
        hostname: "api.github.com",
        path: `/app/installations/${installationId}/access_tokens`,
        headers: {
          Authorization: `Bearer ${jwt}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "tooljet-cypress-gitsync",
          "X-GitHub-Api-Version": "2022-11-28",
        },
        timeout: 30000,
      },
      (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => {
          if (res.statusCode !== 201) {
            let message = body;
            try {
              message = JSON.parse(body).message || body;
            } catch (e) {
              // keep raw body
            }
            reject(
              new Error(
                `GitHub App token request failed: ${res.statusCode} ${message}`
              )
            );
            return;
          }
          const { token, expires_at: expiresAt } = JSON.parse(body);
          resolve({ token, expiresAt: Date.parse(expiresAt) });
        });
      }
    );
    req.on("timeout", () =>
      req.destroy(new Error("GitHub App token request timed out"))
    );
    req.on("error", reject);
    req.end();
  });

const githubAppToken = async ({ appId, installationId, privateKey }) => {
  if (!appId || !installationId || !privateKey) {
    throw new Error(
      "githubAppToken needs appId, installationId and privateKey"
    );
  }
  const key = `${appId}:${installationId}`;
  if (
    cached &&
    cached.key === key &&
    cached.expiresAt - Date.now() > REFRESH_MARGIN_MS
  ) {
    return cached.token;
  }
  let jwt;
  try {
    jwt = makeAppJwt(appId, privateKey);
  } catch (e) {
    throw new Error(`GitHub App private key could not sign: ${e.message}`);
  }
  const { token, expiresAt } = await requestInstallationToken(
    jwt,
    installationId
  );
  cached = { key, token, expiresAt };
  return token;
};

module.exports = { githubAppToken };
