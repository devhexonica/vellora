const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const marketingAgent = require("./marketing-agent");
const db = require("./db");
const auth = require("./auth");
const passwords = require("./password");
const students = require("./students");
const staff = require("./staff");
const mobile = require("./mobile");

const host = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
const port = Number(process.env.PORT || 4173);
// Session cookies carry the Secure flag in production (served over HTTPS).
const secureCookies = process.env.NODE_ENV === "production";
const root = path.resolve(__dirname);
const staffRoot = path.resolve(root, "Vellora-Deployment", "staff");
const publicFiles = new Set([
  "assets/classroom-activity.jpg",
  "assets/hands-on-play.jpg",
  "assets/program-daycare.jpg",
  "assets/program-junior-kg.jpg",
  "assets/program-nursery.jpg",
  "assets/program-playgroup.jpg",
  "assets/program-senior-kg.jpg",
  "assets/syllabus-daycare.pdf",
  "assets/syllabus-junior-kg.pdf",
  "assets/syllabus-nursery.pdf",
  "assets/syllabus-playgroup.pdf",
  "assets/syllabus-senior-kg.pdf",
  "assets/vellora-hero-learning.jpeg",
  "assets/vellora-elephant-logo.png",
  "index.html",
  "script.js",
  "styles.css",
]);
const contentTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".js", "text/javascript; charset=utf-8"],
  [".pdf", "application/pdf"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
]);

const sendJson = (response, status, value, headers = {}) => {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  response.end(JSON.stringify(value));
};

const readJsonBody = async (request, limit = 16_384) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw new RangeError("Request body is too large");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
};

// Blocks a client IP for 15 minutes after 10 failed logins. Behind a reverse
// proxy such as nginx set TRUST_PROXY=1, or every visitor shares the proxy's
// address and one person's failures lock everyone out.
const trustProxy = process.env.TRUST_PROXY === "1";
const loginLimiter = auth.createAttemptLimiter({ maxFailures: 10, windowMs: 15 * 60_000 });

// Only administrators sign in on the website; teachers and parents use the
// mobile app.
const WEB_LOGIN_ROLES = ["superadmin", "admin"];

// Browsers send Origin on cross-site requests; reject those whose origin is
// not this site. Requests without Origin (same-origin GETs, curl) pass.
const isSameOrigin = (request) => {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
};

const VALIDATION_ERRORS = [students.ValidationError, staff.ValidationError];

// Runs an API handler: requires a database; for roles, a valid session
// (cookie or bearer) with one of them; for a body, reads it as JSON. Browser
// writes must come from this site; bearer-token requests (the mobile app)
// carry no ambient credentials and skip that check. handler(context) returns
// the JSON to send; ValidationError and MobileError become 4xx responses.
const handleApi = async (request, response, options, handler) => {
  const { roles, body = false, bodyLimit = 16_384, allowPasswordChangePending = false, failure } = options;
  const pool = db.getPool();
  if (!pool) {
    sendJson(response, 503, { error: "Database not configured" });
    return;
  }
  if (request.method !== "GET" && !auth.usesBearer(request) && !isSameOrigin(request)) {
    sendJson(response, 403, { error: "Cross-origin request rejected" });
    return;
  }
  try {
    let user = null;
    if (roles) {
      const access = await auth.authorize(pool, request, roles, { allowPasswordChangePending });
      if (!access.user) {
        sendJson(response, access.status, { error: access.error, ...(access.code ? { code: access.code } : {}) });
        return;
      }
      user = access.user;
    }
    let payload;
    if (body) {
      try {
        payload = await readJsonBody(request, bodyLimit);
      } catch (error) {
        sendJson(response, error instanceof RangeError ? 413 : 400, {
          error: error instanceof RangeError ? error.message : "Request body must be valid JSON",
        });
        return;
      }
    }
    sendJson(response, 200, await handler({ pool, user, payload }));
  } catch (error) {
    if (VALIDATION_ERRORS.some((type) => error instanceof type)) {
      sendJson(response, 400, { error: error.message });
      return;
    }
    if (error instanceof mobile.MobileError) {
      sendJson(response, error.status, { error: error.message });
      return;
    }
    console.error(`${request.method} ${request.url} failed:`, error.message);
    sendJson(response, 500, { error: failure || "Request could not be completed" });
  }
};

// Like loginLimiter.retryAfterSeconds, but answers 429 itself.
const refuseIfLimited = (request, response) => {
  const retryAfter = loginLimiter.retryAfterSeconds(auth.clientAddress(request, trustProxy));
  if (!retryAfter) return false;
  sendJson(response, 429, { error: "Too many failed attempts. Try again later." }, { "Retry-After": String(retryAfter) });
  return true;
};

// Records a failed password check for the client before rethrowing it.
const countingFailures = (request, run) => async (context) => {
  const key = auth.clientAddress(request, trustProxy);
  try {
    const result = await run(context);
    loginLimiter.reset(key);
    return result;
  } catch (error) {
    if (error instanceof mobile.MobileError && error.status === 401) loginLimiter.recordFailure(key);
    throw error;
  }
};

const routes = new Map([
  ["GET /api/staff", (request, response) => handleApi(request, response, { roles: staff.ADMIN_ROLES },
    async ({ pool, user }) => ({ staff: await staff.listStaff(pool, user) }))],
  ["POST /api/staff/batch", (request, response) => handleApi(request, response,
    { roles: staff.ADMIN_ROLES, body: true, bodyLimit: 8 * 1024 * 1024, failure: "Staff could not be saved" },
    ({ pool, user, payload }) => staff.applyBatch(pool, user, payload))],
  ["GET /api/students", (request, response) => handleApi(request, response, { roles: students.READ_ROLES },
    async ({ pool, user }) => ({ students: await students.listStudents(pool, user) }))],
  ["POST /api/students/batch", (request, response) => handleApi(request, response,
    { roles: students.ADMIN_ROLES, body: true, bodyLimit: 8 * 1024 * 1024, failure: "Students could not be saved" },
    ({ pool, user, payload }) => students.applyBatch(pool, user, payload))],

  ["POST /api/mobile/login", (request, response) => {
    if (refuseIfLimited(request, response)) return;
    return handleApi(request, response, { body: true, failure: "Login could not be completed" },
      countingFailures(request, ({ pool, payload }) => mobile.login(pool, payload)));
  }],
  ["GET /api/mobile/me", (request, response) => handleApi(request, response,
    { roles: mobile.MOBILE_ROLES, allowPasswordChangePending: true },
    async ({ user }) => ({ user: mobile.publicUser(user) }))],
  ["POST /api/mobile/change-password", (request, response) => {
    if (refuseIfLimited(request, response)) return;
    return handleApi(request, response, { roles: mobile.MOBILE_ROLES, allowPasswordChangePending: true, body: true },
      countingFailures(request, ({ pool, user, payload }) => mobile.changePassword(pool, request, user, payload)));
  }],
  ["POST /api/mobile/logout", (request, response) => handleApi(request, response, {},
    async ({ pool }) => {
      if (auth.usesBearer(request)) await auth.destroySession(pool, request);
      return { success: true };
    })],
]);

const server = http.createServer(async (request, response) => {
  const apiPath = String(request.url || "").split("?")[0];

  if (apiPath === "/api/auth/login" && request.method === "POST") {
    const pool = db.getPool();
    if (!pool) {
      sendJson(response, 503, { error: "Database not configured" });
      return;
    }
    let body;
    try {
      body = await readJsonBody(request);
    } catch (error) {
      sendJson(response, error instanceof RangeError ? 413 : 400, {
        error: error instanceof RangeError ? error.message : "Request body must be valid JSON",
      });
      return;
    }
    const clientKey = auth.clientAddress(request, trustProxy);
    const retryAfter = loginLimiter.retryAfterSeconds(clientKey);
    if (retryAfter) {
      sendJson(response, 429, { error: "Too many failed login attempts. Try again later." }, {
        "Retry-After": String(retryAfter),
      });
      return;
    }
    try {
      const email = String(body?.email || "").trim().toLowerCase();
      const password = String(body?.password || "");
      if (!email || !password) {
        sendJson(response, 400, { error: "Email and password are required" });
        return;
      }
      const [rows] = await pool.query(
        "SELECT id, email, role, full_name, phone, password_hash FROM users WHERE LOWER(email) = ? AND is_active = TRUE LIMIT 1",
        [email]
      );
      const { password_hash: storedHash, ...user } = rows[0] || {};
      const valid = await passwords.verifyPassword(password, rows.length ? storedHash : null);
      if (!rows.length || !valid) {
        loginLimiter.recordFailure(clientKey);
        sendJson(response, 401, { error: "Invalid email or password" });
        return;
      }
      loginLimiter.reset(clientKey);
      if (passwords.needsRehash(storedHash)) {
        await pool.query("UPDATE users SET password_hash = ? WHERE id = ?", [
          await passwords.hashPassword(password),
          user.id,
        ]);
      }
      if (!WEB_LOGIN_ROLES.includes(user.role)) {
        sendJson(response, 403, { error: "This account signs in on the Vellora mobile app, not the website." });
        return;
      }
      const token = await auth.createSession(pool, user.id);
      await pool.query("UPDATE users SET last_login_at = NOW() WHERE id = ?", [user.id]);
      sendJson(response, 200, { success: true, user }, {
        "Set-Cookie": auth.sessionCookie(token, { secure: secureCookies }),
      });
    } catch (error) {
      console.error("POST /api/auth/login failed:", error.message);
      sendJson(response, 500, { error: "Login could not be completed" });
    }
    return;
  }

  if (apiPath === "/api/auth/logout" && request.method === "POST") {
    const pool = db.getPool();
    try {
      if (pool) await auth.destroySession(pool, request);
    } catch (error) {
      console.error("POST /api/auth/logout failed:", error.message);
    }
    sendJson(response, 200, { success: true }, {
      "Set-Cookie": auth.clearedSessionCookie({ secure: secureCookies }),
    });
    return;
  }

  if (apiPath === "/api/health/db" && request.method === "GET") {
    try {
      const status = await db.ping();
      sendJson(response, status.connected ? 200 : 503, status);
    } catch (error) {
      console.error("GET /api/health/db failed:", error.message);
      sendJson(response, 500, { connected: false, error: "Database check failed" });
    }
    return;
  }

  const route = routes.get(`${request.method} ${apiPath}`);
  if (route) {
    await route(request, response);
    return;
  }

  if (apiPath.startsWith("/api/")) {
    sendJson(response, 404, { error: "Not found" });
    return;
  }

  if (marketingAgent.handle(request, response)) {
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" });
    response.end("Method not allowed");
    return;
  }

  let pathname;

  try {
    pathname = decodeURIComponent(new URL(request.url, `http://${host}:${port}`).pathname);
  } catch {
    response.writeHead(400);
    response.end("Invalid URL");
    return;
  }

  const relativePath = pathname === "/" ? "index.html" : pathname.slice(1);
  let filePath;

  if (relativePath === "staff" || relativePath.startsWith("staff/")) {
    const staffRelativePath = relativePath === "staff" || relativePath === "staff/"
      ? "index.html"
      : relativePath.slice("staff/".length);
    filePath = path.resolve(staffRoot, staffRelativePath);

    const relativeToStaff = path.relative(staffRoot, filePath);
    if (relativeToStaff.startsWith("..") || path.isAbsolute(relativeToStaff)) {
      response.writeHead(403);
      response.end("Forbidden");
      return;
    }
  } else {
    if (!publicFiles.has(relativePath)) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }
    filePath = path.resolve(root, relativePath);

    const relativeToRoot = path.relative(root, filePath);
    if (relativeToRoot.startsWith("..") || path.isAbsolute(relativeToRoot)) {
      response.writeHead(403);
      response.end("Forbidden");
      return;
    }
  }

  const contentType = contentTypes.get(path.extname(filePath).toLowerCase());

  if (!contentType) {
    response.writeHead(404);
    response.end("Not found");
    return;
  }

  fs.stat(filePath, (statError, stats) => {
    if (statError || !stats.isFile()) {
      response.writeHead(404);
      response.end("Not found");
      return;
    }

    response.writeHead(200, {
      "Content-Length": stats.size,
      "Content-Type": contentType,
      ...(path.extname(filePath).toLowerCase() === ".pdf"
        ? { "Content-Disposition": `attachment; filename="${path.basename(filePath)}"` }
        : {}),
      "X-Content-Type-Options": "nosniff",
    });

    if (request.method === "HEAD") {
      response.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    stream.on("error", () => {
      if (!response.headersSent) {
        response.writeHead(500);
      }
      response.end("Unable to read file");
    });
    stream.pipe(response);
  });
});

server.on("error", (error) => {
  console.error(`Unable to start local website at http://${host}:${port}: ${error.message}`);
  process.exitCode = 1;
});

marketingAgent.startScheduler();

server.listen(port, host, () => {
  console.log(`Vellora Preschool website is running at http://${host}:${port}`);
});
