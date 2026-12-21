const crypto = require("node:crypto");

const SESSION_COOKIE = "vellora_session";
const SESSION_TTL_SECONDS = 8 * 60 * 60;

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

function parseCookies(header) {
  const cookies = Object.create(null);
  for (const part of String(header || "").split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    if (!name || name in cookies) continue;
    try {
      cookies[name] = decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      // Ignore malformed cookie values.
    }
  }
  return cookies;
}

function buildCookie(value, maxAge, secure) {
  return [
    `${SESSION_COOKIE}=${value}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${maxAge}`,
    ...(secure ? ["Secure"] : []),
  ].join("; ");
}

const sessionCookie = (token, { secure = false } = {}) => buildCookie(token, SESSION_TTL_SECONDS, secure);
const clearedSessionCookie = ({ secure = false } = {}) => buildCookie("", 0, secure);

// Mobile-app sessions last longer; the app keeps its token in secure storage.
const MOBILE_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60;

async function createSession(pool, userId, ttlSeconds = SESSION_TTL_SECONDS) {
  const token = crypto.randomBytes(32).toString("base64url");
  await pool.query("DELETE FROM sessions WHERE expires_at <= NOW()");
  await pool.query(
    "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? SECOND))",
    [userId, hashToken(token), ttlSeconds]
  );
  return token;
}

// The token from "Authorization: Bearer <token>" (mobile app), or null.
function readBearerToken(request) {
  const match = /^Bearer\s+([A-Za-z0-9_-]{20,200})\s*$/i.exec(String(request.headers.authorization || ""));
  return match ? match[1] : null;
}

// True when the request authenticates with a bearer token. Such requests
// carry no ambient browser credentials, so they need no same-origin check.
const usesBearer = (request) => Boolean(request.headers.authorization);

// A request that sends an Authorization header is judged by it alone, never
// falling back to a cookie.
function readSessionToken(request) {
  if (usesBearer(request)) return readBearerToken(request);
  return parseCookies(request.headers.cookie)[SESSION_COOKIE] || null;
}

async function getSessionUser(pool, request) {
  const token = readSessionToken(request);
  if (!token) return null;
  const [rows] = await pool.query(
    "SELECT u.id, u.email, u.mobile, u.role, u.full_name, u.assigned_class, u.must_change_password FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > NOW() AND u.is_active = TRUE LIMIT 1",
    [hashToken(token)]
  );
  if (!rows[0]) return null;
  return { ...rows[0], must_change_password: Boolean(rows[0].must_change_password) };
}

// Deletes every session of a user except the one this request uses.
async function destroyOtherSessions(pool, request, userId) {
  const token = readSessionToken(request);
  await pool.query("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", [userId, token ? hashToken(token) : ""]);
}

async function destroySession(pool, request) {
  const token = readSessionToken(request);
  if (!token) return;
  await pool.query("DELETE FROM sessions WHERE token_hash = ?", [hashToken(token)]);
}

// Returns { user } when the request carries a valid session for one of the
// allowed roles, otherwise { status, error } describing why it was refused.
// An account still on the temporary password the school issued may only
// change it (see allowPasswordChangePending).
async function authorize(pool, request, allowedRoles, { allowPasswordChangePending = false } = {}) {
  const user = await getSessionUser(pool, request);
  if (!user) return { status: 401, error: "Authentication required" };
  if (!allowedRoles.includes(user.role)) return { status: 403, error: "Forbidden" };
  if (user.must_change_password && !allowPasswordChangePending) {
    return { status: 403, error: "Set a new password first", code: "PASSWORD_CHANGE_REQUIRED" };
  }
  return { user };
}

// The client's address. Behind a reverse proxy (trustProxy) it is the last
// X-Forwarded-For entry, the one the proxy itself appended (earlier entries
// can be forged by the client), else X-Real-IP. Without a trusted proxy the
// socket address is used and forwarding headers are ignored.
function clientAddress(request, trustProxy = false) {
  if (trustProxy) {
    const forwarded = String(request.headers["x-forwarded-for"] || "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    if (forwarded.length) return forwarded[forwarded.length - 1];
    const realIp = String(request.headers["x-real-ip"] || "").trim();
    if (realIp) return realIp;
  }
  return request.socket?.remoteAddress || "unknown";
}

// Counts failed attempts per key (e.g. client IP) in a fixed window and blocks
// the key once it reaches maxFailures, until the window ends.
function createAttemptLimiter({ maxFailures = 10, windowMs = 15 * 60_000, maxKeys = 10_000, now = Date.now } = {}) {
  const entries = new Map();

  const current = (key) => {
    const entry = entries.get(key);
    if (entry && entry.resetAt <= now()) {
      entries.delete(key);
      return null;
    }
    return entry || null;
  };

  const prune = () => {
    for (const [key, entry] of entries) {
      if (entry.resetAt <= now()) entries.delete(key);
    }
    while (entries.size >= maxKeys) entries.delete(entries.keys().next().value);
  };

  return {
    retryAfterSeconds(key) {
      const entry = current(key);
      if (!entry || entry.count < maxFailures) return 0;
      return Math.max(1, Math.ceil((entry.resetAt - now()) / 1000));
    },
    recordFailure(key) {
      let entry = current(key);
      if (!entry) {
        if (entries.size >= maxKeys) prune();
        entry = { count: 0, resetAt: now() + windowMs };
        entries.set(key, entry);
      }
      entry.count += 1;
    },
    reset(key) {
      entries.delete(key);
    },
  };
}

module.exports = {
  SESSION_COOKIE,
  SESSION_TTL_SECONDS,
  MOBILE_SESSION_TTL_SECONDS,
  parseCookies,
  sessionCookie,
  clearedSessionCookie,
  createSession,
  readBearerToken,
  usesBearer,
  getSessionUser,
  destroySession,
  destroyOtherSessions,
  authorize,
  createAttemptLimiter,
  clientAddress,
};
