// Push notifications to phones through Firebase Cloud Messaging (HTTP v1 API).
// The server signs in with a Firebase service account: a JSON key file named
// by FIREBASE_SERVICE_ACCOUNT_FILE in .env, kept outside the repository. With
// no key file push is off; notifications still reach the app's inbox.
const crypto = require("node:crypto");
const fs = require("node:fs");

const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
const DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";
const PARALLEL = 10;

const base64url = (value) => Buffer.from(value).toString("base64url");

let cachedAccount;
let cachedAccess = null;

// { projectId, clientEmail, privateKey, tokenUri } or null when not set up.
function loadAccount(env = process.env, readFile = fs.readFileSync) {
  const file = String(env.FIREBASE_SERVICE_ACCOUNT_FILE || "").trim();
  if (!file) return null;
  try {
    const json = JSON.parse(readFile(file, "utf8"));
    if (!json.project_id || !json.client_email || !json.private_key) throw new Error("project_id, client_email or private_key missing");
    return { projectId: json.project_id, clientEmail: json.client_email, privateKey: json.private_key, tokenUri: json.token_uri || DEFAULT_TOKEN_URI };
  } catch (error) {
    console.error(`Firebase service account ${file} could not be read: ${error.message}. Push notifications are off.`);
    return null;
  }
}

function account() {
  if (cachedAccount === undefined) cachedAccount = loadAccount();
  return cachedAccount;
}

const isConfigured = () => Boolean(account());

// A signed JWT asking Google for an access token (RS256).
function signedAssertion(serviceAccount, nowSeconds) {
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(JSON.stringify({
    iss: serviceAccount.clientEmail,
    scope: SCOPE,
    aud: serviceAccount.tokenUri,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  }));
  const signature = crypto.sign("RSA-SHA256", Buffer.from(`${header}.${claims}`), serviceAccount.privateKey).toString("base64url");
  return `${header}.${claims}.${signature}`;
}

async function accessToken(serviceAccount, fetchImpl = fetch, now = Date.now()) {
  if (cachedAccess && cachedAccess.email === serviceAccount.clientEmail && cachedAccess.expiresAt > now + 60_000) return cachedAccess.token;
  const response = await fetchImpl(serviceAccount.tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: signedAssertion(serviceAccount, Math.floor(now / 1000)),
    }).toString(),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.access_token) throw new Error(`Google sign-in failed (HTTP ${response.status}${data.error ? `: ${data.error}` : ""})`);
  cachedAccess = { email: serviceAccount.clientEmail, token: data.access_token, expiresAt: now + (Number(data.expires_in) || 3600) * 1000 };
  return cachedAccess.token;
}

// The FCM message for one phone. data values must be strings.
function buildMessage(token, { title, body, data = {} }) {
  const stringData = {};
  for (const [key, value] of Object.entries(data)) stringData[key] = typeof value === "string" ? value : JSON.stringify(value);
  return {
    message: {
      token,
      notification: { title, body },
      data: stringData,
      android: {
        priority: "high",
        notification: { channel_id: "default", color: "#6248E8", sound: "default" },
      },
    },
  };
}

// A token Firebase says will never work again (app uninstalled, signed out).
const isDeadToken = (status, error) => {
  if (status === 404) return true;
  const codes = (error?.details || []).map((detail) => detail?.errorCode);
  return codes.includes("UNREGISTERED") || (status === 400 && codes.includes("INVALID_ARGUMENT") && /token/i.test(error?.message || ""));
};

// Sends one notification to each token. Returns { sent, failed, deadTokens }.
async function sendToTokens(tokens, notification, { serviceAccount = account(), fetchImpl = fetch } = {}) {
  const result = { sent: 0, failed: 0, deadTokens: [] };
  if (!serviceAccount || !tokens.length) return result;
  const bearer = await accessToken(serviceAccount, fetchImpl);
  const url = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(serviceAccount.projectId)}/messages:send`;
  const queue = [...new Set(tokens)];
  const worker = async () => {
    while (queue.length) {
      const token = queue.shift();
      try {
        const response = await fetchImpl(url, {
          method: "POST",
          headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
          body: JSON.stringify(buildMessage(token, notification)),
        });
        if (response.ok) {
          result.sent += 1;
          continue;
        }
        const data = await response.json().catch(() => ({}));
        result.failed += 1;
        if (isDeadToken(response.status, data.error)) result.deadTokens.push(token);
      } catch {
        result.failed += 1;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
  return result;
}

module.exports = { loadAccount, isConfigured, signedAssertion, accessToken, buildMessage, isDeadToken, sendToTokens };
