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

async function createSession(pool, userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  await pool.query("DELETE FROM sessions WHERE expires_at <= NOW()");
  await pool.query(
    "INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? SECOND))",
    [userId, hashToken(token), SESSION_TTL_SECONDS]
  );
  return token;
}

function readSessionToken(request) {
  return parseCookies(request.headers.cookie)[SESSION_COOKIE] || null;
}

async function getSessionUser(pool, request) {
  const token = readSessionToken(request);
  if (!token) return null;
  const [rows] = await pool.query(
    "SELECT u.id, u.email, u.role, u.full_name, u.assigned_class FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > NOW() AND u.is_active = TRUE LIMIT 1",
    [hashToken(token)]
  );
  return rows[0] || null;
}

async function destroySession(pool, request) {
  const token = readSessionToken(request);
  if (!token) return;
  await pool.query("DELETE FROM sessions WHERE token_hash = ?", [hashToken(token)]);
}

// Returns { user } when the request carries a valid session for one of the
// allowed roles, otherwise { status, error } describing why it was refused.
async function authorize(pool, request, allowedRoles) {
  const user = await getSessionUser(pool, request);
  if (!user) return { status: 401, error: "Authentication required" };
  if (!allowedRoles.includes(user.role)) return { status: 403, error: "Forbidden" };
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
  parseCookies,
  sessionCookie,
  clearedSessionCookie,
  createSession,
  getSessionUser,
  destroySession,
  authorize,
  createAttemptLimiter,
  clientAddress,
};
