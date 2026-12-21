const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const marketingAgent = require("./marketing-agent");
const db = require("./db");
const auth = require("./auth");
const passwords = require("./password");
const students = require("./students");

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

// Roles allowed to read the staff list.
const STAFF_READERS = ["superadmin", "admin"];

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

// Runs a protected read: requires a database, a valid session cookie and an
// allowed role before running the query.
const handleProtectedRead = async (request, response, allowedRoles, query, key) => {
  const pool = db.getPool();
  if (!pool) {
    sendJson(response, 503, { error: "Database not configured" });
    return;
  }
  try {
    const access = await auth.authorize(pool, request, allowedRoles);
    if (!access.user) {
      sendJson(response, access.status, { error: access.error });
      return;
    }
    const [rows] = await pool.query(query);
    sendJson(response, 200, { [key]: rows });
  } catch (error) {
    console.error(`GET /api/${key} failed:`, error.message);
    sendJson(response, 500, { error: "Request could not be completed" });
  }
};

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

  if (apiPath === "/api/staff" && request.method === "GET") {
    await handleProtectedRead(
      request,
      response,
      STAFF_READERS,
      "SELECT u.id, u.email, u.role, u.full_name, u.phone, u.is_active, sp.employee_code, sp.designation FROM users u LEFT JOIN staff_profiles sp ON sp.user_id = u.id ORDER BY u.created_at DESC",
      "staff"
    );
    return;
  }

  if (apiPath === "/api/students" && request.method === "GET") {
    const pool = db.getPool();
    if (!pool) {
      sendJson(response, 503, { error: "Database not configured" });
      return;
    }
    try {
      const access = await auth.authorize(pool, request, students.READ_ROLES);
      if (!access.user) {
        sendJson(response, access.status, { error: access.error });
        return;
      }
      sendJson(response, 200, { students: await students.listStudents(pool, access.user) });
    } catch (error) {
      console.error("GET /api/students failed:", error.message);
      sendJson(response, 500, { error: "Request could not be completed" });
    }
    return;
  }

  if (apiPath === "/api/students/batch" && request.method === "POST") {
    const pool = db.getPool();
    if (!pool) {
      sendJson(response, 503, { error: "Database not configured" });
      return;
    }
    if (!isSameOrigin(request)) {
      sendJson(response, 403, { error: "Cross-origin request rejected" });
      return;
    }
    try {
      const access = await auth.authorize(pool, request, students.ADMIN_ROLES);
      if (!access.user) {
        sendJson(response, access.status, { error: access.error });
        return;
      }
      let payload;
      try {
        payload = await readJsonBody(request, 8 * 1024 * 1024);
      } catch (error) {
        sendJson(response, error instanceof RangeError ? 413 : 400, {
          error: error instanceof RangeError ? error.message : "Request body must be valid JSON",
        });
        return;
      }
      sendJson(response, 200, await students.applyBatch(pool, access.user, payload));
    } catch (error) {
      if (error instanceof students.ValidationError) {
        sendJson(response, 400, { error: error.message });
        return;
      }
      console.error("POST /api/students/batch failed:", error.message);
      sendJson(response, 500, { error: "Students could not be saved" });
    }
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
