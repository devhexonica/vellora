const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const crypto = require("node:crypto");
const marketingAgent = require("./marketing-agent");
const db = require("./db");

const host = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
const port = Number(process.env.PORT || 4173);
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

const server = http.createServer(async (request, response) => {
  if (request.url === "/api/auth/login" && request.method === "POST") {
    const pool = db.getPool();
    if (!pool) {
      response.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "Database not configured" }));
      return;
    }
    try {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      if (!email || !password) {
        response.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "Email and password are required" }));
        return;
      }
      const passwordHash = crypto.createHash("sha256").update(password).digest("hex");
      const [rows] = await pool.query(
        "SELECT id, email, role, full_name, phone, is_active FROM users WHERE LOWER(email) = ? AND password_hash = ? AND is_active = TRUE LIMIT 1",
        [email, passwordHash]
      );
      if (!rows.length) {
        response.writeHead(401, { "Content-Type": "application/json; charset=utf-8" });
        response.end(JSON.stringify({ error: "Invalid email or password" }));
        return;
      }
      const user = rows[0];
      await pool.query("UPDATE users SET last_login_at = NOW() WHERE id = ?", [user.id]);
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ success: true, user }));
    } catch (error) {
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: error.message }));
    }
    return;
  }

  if (request.url === "/api/health/db" && request.method === "GET") {
    try {
      const status = await db.ping();
      response.writeHead(status.connected ? 200 : 503, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify(status));
    } catch (error) {
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ connected: false, error: error.message }));
    }
    return;
  }

  if (request.url === "/api/staff" && request.method === "GET") {
    const pool = db.getPool();
    if (!pool) {
      response.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "Database not configured" }));
      return;
    }
    try {
      const [rows] = await pool.query(
        "SELECT u.id, u.email, u.role, u.full_name, u.phone, u.is_active, sp.employee_code, sp.designation FROM users u LEFT JOIN staff_profiles sp ON sp.user_id = u.id ORDER BY u.created_at DESC"
      );
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ staff: rows }));
    } catch (error) {
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: error.message }));
    }
    return;
  }

  if (request.url === "/api/students" && request.method === "GET") {
    const pool = db.getPool();
    if (!pool) {
      response.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "Database not configured" }));
      return;
    }
    try {
      const [rows] = await pool.query(
        "SELECT s.id, s.admission_no, s.first_name, s.last_name, s.date_of_birth, s.status, p.name AS program_name FROM students s LEFT JOIN programs p ON p.id = s.program_id ORDER BY s.created_at DESC"
      );
      response.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ students: rows }));
    } catch (error) {
      response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: error.message }));
    }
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
