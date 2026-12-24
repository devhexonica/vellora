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
const records = require("./records");
const staffApp = require("./staff-app");
const homework = require("./homework");
const marks = require("./marks");
const parents = require("./parents");
const logins = require("./logins");
const pdf = require("./pdf");
const notifications = require("./notifications");
const reminders = require("./reminders");
const office = require("./office");
const fees = require("./fees");
const studentAttendance = require("./student-attendance");
const backups = require("./backups");
const messages = require("./messages");
const certificates = require("./certificates");
const admissions = require("./admissions");
const inventory = require("./inventory");
const marketing = require("./marketing");
const posterAi = require("./poster-ai");

const host = process.env.HOST || (process.env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1");
const port = Number(process.env.PORT || 4173);
// Session cookies carry the Secure flag in production (served over HTTPS).
const secureCookies = process.env.NODE_ENV === "production";
const root = path.resolve(__dirname);
const staffRoot = path.resolve(root, "Vellora-Deployment", "staff");
const publicFiles = new Set([
  "assets/classroom-activity.jpg",
  "assets/hands-on-play.jpg",
  "assets/hexonica-logo.svg",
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
  "assets/vellora-share.jpg",
  // Poster fonts for Marketing Studio.
  "assets/fonts/Fredoka-SemiBold.ttf",
  "assets/fonts/NotoSans-SemiBold.ttf",
  "assets/fonts/NotoSans-Bold.ttf",
  "assets/fonts/NotoSansDevanagari-SemiBold.ttf",
  "assets/fonts/NotoSansDevanagari-Bold.ttf",
  "index.html",
  "robots.txt",
  "script.js",
  "sitemap.xml",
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
  [".ttf", "font/ttf"],
  [".txt", "text/plain; charset=utf-8"],
  [".xml", "application/xml; charset=utf-8"],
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
const NOT_FOUND_ERRORS = [staffApp.NotFoundError, homework.NotFoundError, parents.NotFoundError, office.NotFoundError,
  messages.NotFoundError, certificates.NotFoundError, admissions.NotFoundError, inventory.NotFoundError, logins.NotFoundError,
  marketing.NotFoundError, posterAi.NotFoundError];

// This site's address for links printed on posters: PUBLIC_SITE_URL, or the
// address the request came to.
const siteOrigin = (request) => process.env.PUBLIC_SITE_URL
  || `${secureCookies ? "https" : "http"}://${request.headers.host || `${host}:${port}`}`;

// The website's admission enquiry form: at most 5 enquiries an hour per address.
const enquiryLimiter = auth.createAttemptLimiter({ maxFailures: 5, windowMs: 60 * 60_000 });

// A handler's binary answer (PDF, photo) instead of JSON.
class FileResult {
  constructor(buffer, contentType, { fileName = null, cache = null } = {}) {
    Object.assign(this, { buffer, contentType, fileName, cache });
  }
}
const pdfResult = (buffer, fileName) => new FileResult(buffer, "application/pdf", { fileName });
// A large file sent from disk (backups).
class StreamResult {
  constructor(filePath, contentType, fileName) {
    Object.assign(this, { filePath, contentType, fileName });
  }
}
const queryOf = (request) => new URL(request.url, "http://localhost").searchParams;
const safeFileName = (value) => String(value).replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 80);

const ALL_MOBILE = mobile.MOBILE_ROLES;
const STAFF_APP = staffApp.STAFF_ROLES;
const TEACHERS = ["teacher", "assistant_teacher"];
const ADMINS = students.ADMIN_ROLES;
// Marketing: the office, and staff the principal allowed (checked in marketing.js).
const MARKETERS = [...new Set([...ADMINS, ...STAFF_APP])];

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
    const result = await handler({ pool, user, payload });
    if (result instanceof StreamResult) {
      const stat = await fs.promises.stat(result.filePath);
      response.writeHead(200, {
        "Content-Type": result.contentType,
        "Content-Length": stat.size,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": `attachment; filename="${result.fileName}"`,
      });
      fs.createReadStream(result.filePath).on("error", () => response.destroy()).pipe(response);
      return;
    }
    if (result instanceof FileResult) {
      response.writeHead(200, {
        "Content-Type": result.contentType,
        "Content-Length": result.buffer.length,
        "Cache-Control": result.cache || "private, no-store",
        "X-Content-Type-Options": "nosniff",
        ...(result.fileName ? { "Content-Disposition": `attachment; filename="${result.fileName}"` } : {}),
      });
      response.end(result.buffer);
      return;
    }
    sendJson(response, 200, result);
  } catch (error) {
    if (VALIDATION_ERRORS.some((type) => error instanceof type)) {
      sendJson(response, 400, { error: error.message });
      return;
    }
    if (NOT_FOUND_ERRORS.some((type) => error instanceof type)) {
      sendJson(response, 404, { error: error.message });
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
    async ({ pool, user }) => ({
      user: mobile.publicUser(user),
      isStaff: STAFF_APP.includes(user.role),
      isOffice: ADMINS.includes(user.role),
      canMarket: user.must_change_password ? false : await marketing.hasAccess(pool, user).catch(() => false),
      childrenCount: user.must_change_password ? 0 : (await students.childrenOf(pool, user)).length,
      unread: user.must_change_password ? 0 : (await notifications.unreadCount(pool, user)).unread,
      unreadMessages: user.must_change_password ? 0 : await messages.unreadTotal(pool, user),
    }))],

  // Notifications: inbox, sending, and the phone's push token.
  ["GET /api/mobile/notifications", (request, response) => handleApi(request, response, { roles: ALL_MOBILE },
    ({ pool, user }) => notifications.inbox(pool, user))],
  ["GET /api/mobile/notifications/unread", (request, response) => handleApi(request, response, { roles: ALL_MOBILE },
    ({ pool, user }) => notifications.unreadCount(pool, user))],
  ["POST /api/mobile/notifications/seen", (request, response) => handleApi(request, response, { roles: ALL_MOBILE },
    ({ pool, user }) => notifications.markSeen(pool, user))],
  ["POST /api/mobile/notifications", (request, response) => handleApi(request, response,
    { roles: [...TEACHERS, ...ADMINS], body: true, failure: "The notification could not be sent" },
    ({ pool, user, payload }) => notifications.send(pool, user, payload))],
  ["POST /api/mobile/push/register", (request, response) => handleApi(request, response, { roles: ALL_MOBILE, body: true },
    ({ pool, user, payload }) => notifications.registerToken(pool, user, payload))],
  ["POST /api/mobile/push/unregister", (request, response) => handleApi(request, response,
    { roles: ALL_MOBILE, allowPasswordChangePending: true, body: true },
    ({ pool, user, payload }) => notifications.removeToken(pool, user, payload))],

  // The office on the website (cookie) and in the app (bearer): notices and
  // fee due dates.
  ["GET /api/notifications/sent", (request, response) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => notifications.sent(pool, user))],
  ["POST /api/notifications", (request, response) => handleApi(request, response,
    { roles: ADMINS, body: true, failure: "The notification could not be sent" },
    ({ pool, user, payload }) => notifications.send(pool, user, payload))],
  ["GET /api/fees/due-dates", (request, response) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => fees.getDueDates(pool, user))],
  ["POST /api/fees/due-dates", (request, response) => handleApi(request, response,
    { roles: ADMINS, body: true, failure: "The due dates could not be saved" },
    ({ pool, user, payload }) => fees.saveDueDates(pool, user, payload))],

  // Parent-teacher messages (one conversation per child).
  ["GET /api/mobile/messages", (request, response) => handleApi(request, response, { roles: ALL_MOBILE },
    ({ pool, user }) => messages.threads(pool, user))],

  // Certificates and ID cards (office).
  ["GET /api/certificates", (request, response) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => certificates.list(pool, user, queryOf(request).get("student")))],
  ["POST /api/certificates", (request, response) => handleApi(request, response,
    { roles: ADMINS, body: true, failure: "The certificate could not be issued" },
    ({ pool, user, payload }) => certificates.issue(pool, user, payload))],
  ["GET /api/id-cards/pdf", (request, response) => handleApi(request, response, { roles: ADMINS },
    async ({ pool, user }) => {
      const query = queryOf(request);
      const result = await certificates.idCards(pool, user, { studentId: query.get("student"), className: query.get("class") });
      return pdfResult(result.buffer, safeFileName(result.fileName));
    })],

  // Admissions: the website's enquiry form (no sign-in) and the office's list.
  ["POST /api/admissions/enquiry", (request, response) => {
    const key = auth.clientAddress(request, trustProxy);
    const retryAfter = enquiryLimiter.retryAfterSeconds(key);
    if (retryAfter) {
      sendJson(response, 429, { error: "Too many enquiries from here. Please call or WhatsApp the school." }, { "Retry-After": String(retryAfter) });
      return;
    }
    return handleApi(request, response, { body: true, bodyLimit: 8 * 1024, failure: "The enquiry could not be sent" },
      async ({ pool, payload }) => {
        const result = await admissions.submitPublic(pool, payload);
        enquiryLimiter.recordFailure(key);
        return result;
      });
  }],
  ["GET /api/admissions", (request, response) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => admissions.list(pool, user, queryOf(request).get("status")))],
  ["POST /api/admissions", (request, response) => handleApi(request, response, { roles: ADMINS, body: true },
    ({ pool, user, payload }) => admissions.create(pool, user, payload))],

  // Marketing Studio (office, website and app).
  ["GET /api/marketing", (request, response) => handleApi(request, response, { roles: MARKETERS },
    ({ pool, user }) => marketing.overview(pool, user, siteOrigin(request)))],
  ["POST /api/marketing/campaigns", (request, response) => handleApi(request, response,
    { roles: MARKETERS, body: true, bodyLimit: 64 * 1024, failure: "The campaign could not be saved" },
    ({ pool, user, payload }) => marketing.save(pool, user, payload, siteOrigin(request)))],
  ["POST /api/marketing/photos", (request, response) => handleApi(request, response,
    { roles: MARKETERS, body: true, bodyLimit: 18 * 1024 * 1024, failure: "The photo could not be saved" },
    ({ pool, user, payload }) => marketing.addPhoto(pool, user, payload))],

  ["GET /api/marketing/ai", (request, response) => handleApi(request, response, { roles: MARKETERS },
    async ({ pool, user }) => {
      await marketing.assertOffice(pool, user);
      return posterAi.day(pool, queryOf(request).get("date"));
    })],
  ["POST /api/marketing/ai/refresh", (request, response) => handleApi(request, response,
    { roles: MARKETERS, body: true, failure: "The poster could not be started" },
    async ({ pool, user, payload }) => {
      await marketing.assertOffice(pool, user);
      return posterAi.refresh(pool, user, payload);
    })],

  // Inventory (office).
  ["GET /api/inventory", (request, response) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => inventory.items(pool, user))],
  ["POST /api/inventory/items", (request, response) => handleApi(request, response, { roles: ADMINS, body: true },
    ({ pool, user, payload }) => inventory.saveItem(pool, user, payload))],

  // Backups (website administrators).
  ["GET /api/backups", (request, response) => handleApi(request, response, { roles: WEB_LOGIN_ROLES },
    () => backups.list())],
  ["POST /api/backups", (request, response) => handleApi(request, response, { roles: WEB_LOGIN_ROLES, failure: "The backup failed" },
    async () => ({ backup: await backups.backupNow(), ...(await backups.list()) }))],

  // The office in the app (principal): summary, students and fees, staff
  // attendance, leave, holidays, reports.
  ["GET /api/mobile/office/summary", (request, response) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => office.summary(pool, user))],
  ["GET /api/mobile/office/students", (request, response) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => office.studentList(pool, user, queryOf(request).get("class")))],
  ["POST /api/mobile/office/students", (request, response) => handleApi(request, response,
    { roles: ADMINS, body: true, failure: "The student could not be saved" },
    ({ pool, user, payload }) => office.saveStudent(pool, user, payload))],
  ["POST /api/mobile/office/payments", (request, response) => handleApi(request, response,
    { roles: ADMINS, body: true, failure: "The payment could not be recorded" },
    ({ pool, user, payload }) => office.recordPayment(pool, user, payload))],
  ["GET /api/mobile/office/staff", (request, response) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => office.staffDay(pool, user, queryOf(request).get("date")))],
  ["POST /api/mobile/office/attendance", (request, response) => handleApi(request, response, { roles: ADMINS, body: true },
    ({ pool, user, payload }) => office.markAttendance(pool, user, payload))],
  ["GET /api/mobile/office/leaves", (request, response) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => office.leaveList(pool, user))],
  ["POST /api/mobile/office/holidays", (request, response) => handleApi(request, response, { roles: ADMINS, body: true },
    ({ pool, user, payload }) => office.addHoliday(pool, user, payload))],
  ["GET /api/mobile/office/reports", (request, response) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => office.reports(pool, user, queryOf(request).get("month")))],

  // Staff in the app: profile, attendance, leave, holidays, documents.
  ["GET /api/mobile/staff/profile", (request, response) => handleApi(request, response, { roles: STAFF_APP },
    ({ pool, user }) => staffApp.profile(pool, user))],
  ["GET /api/mobile/attendance", (request, response) => handleApi(request, response, { roles: STAFF_APP },
    ({ pool, user }) => staffApp.attendance(pool, user, queryOf(request).get("month")))],
  ["POST /api/mobile/attendance/check-in", (request, response) => handleApi(request, response, { roles: STAFF_APP, body: true },
    ({ pool, user, payload }) => staffApp.checkIn(pool, user, payload))],
  ["POST /api/mobile/attendance/check-out", (request, response) => handleApi(request, response, { roles: STAFF_APP, body: true },
    ({ pool, user, payload }) => staffApp.checkOut(pool, user, payload))],
  ["GET /api/mobile/leaves", (request, response) => handleApi(request, response, { roles: STAFF_APP },
    ({ pool, user }) => staffApp.leaves(pool, user))],
  ["POST /api/mobile/leaves", (request, response) => handleApi(request, response, { roles: STAFF_APP, body: true },
    ({ pool, user, payload }) => staffApp.requestLeave(pool, user, payload))],
  ["GET /api/mobile/holidays", (request, response) => handleApi(request, response, { roles: ALL_MOBILE },
    ({ pool }) => staffApp.holidays(pool))],
  ["GET /api/mobile/documents", (request, response) => handleApi(request, response, { roles: STAFF_APP },
    ({ pool, user }) => staffApp.documents(pool, user))],

  // Student attendance: the class teacher (or office) marks a class; the
  // office sees every class and the monthly register.
  ["GET /api/mobile/student-attendance", (request, response) => handleApi(request, response, { roles: [...TEACHERS, ...ADMINS] },
    ({ pool, user }) => studentAttendance.forClass(pool, user, { className: queryOf(request).get("class"), date: queryOf(request).get("date") }))],
  ["POST /api/mobile/student-attendance", (request, response) => handleApi(request, response,
    { roles: [...TEACHERS, ...ADMINS], body: true, bodyLimit: 128 * 1024, failure: "Attendance could not be saved" },
    ({ pool, user, payload }) => studentAttendance.save(pool, user, payload))],
  ["GET /api/student-attendance/overview", (request, response) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => studentAttendance.overview(pool, user, queryOf(request).get("date")))],
  ["GET /api/student-attendance/register", (request, response) => handleApi(request, response, { roles: [...TEACHERS, ...ADMINS] },
    ({ pool, user }) => studentAttendance.register(pool, user, { className: queryOf(request).get("class"), month: queryOf(request).get("month") }))],

  // Homework and marks.
  ["GET /api/mobile/homework", (request, response) => handleApi(request, response, { roles: ALL_MOBILE },
    ({ pool, user }) => homework.list(pool, user, { className: queryOf(request).get("class") }))],
  ["POST /api/mobile/homework", (request, response) => handleApi(request, response,
    { roles: [...TEACHERS, ...ADMINS], body: true, bodyLimit: 60 * 1024 * 1024, failure: "Homework could not be saved" },
    ({ pool, user, payload }) => homework.create(pool, user, payload, staffApp.todayIso()))],
  ["GET /api/mobile/marks", (request, response) => handleApi(request, response, { roles: TEACHERS },
    ({ pool, user }) => marks.forClass(pool, user, queryOf(request).get("exam")))],
  ["POST /api/mobile/marks", (request, response) => handleApi(request, response, { roles: TEACHERS, body: true, bodyLimit: 512 * 1024 },
    ({ pool, user, payload }) => marks.save(pool, user, payload))],

  // Parents (and staff who are also parents).
  ["GET /api/mobile/children", (request, response) => handleApi(request, response, { roles: ALL_MOBILE },
    ({ pool, user }) => parents.children(pool, user))],

  // Office: parent passwords; the portal's other record collections.
  ["GET /api/parents/accounts", (request, response) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => parents.accounts(pool, user))],
  ["POST /api/parents/password", (request, response) => handleApi(request, response, { roles: ADMINS, body: true },
    ({ pool, user, payload }) => parents.issuePassword(pool, user, payload))],
  ["GET /api/mobile/office/logins", (request, response) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => logins.list(pool, user))],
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

// Routes with a path parameter: [method, pattern, handler(request, response, match)].
const patternRoutes = [
  ["GET", /^\/api\/records\/([A-Za-z]+)$/, (request, response, [, collection]) => handleApi(request, response, { roles: ADMINS },
    async ({ pool, user }) => ({ records: await records.list(pool, user, collection) }))],
  ["POST", /^\/api\/records\/([A-Za-z]+)\/batch$/, (request, response, [, collection]) => handleApi(request, response,
    { roles: ADMINS, body: true, bodyLimit: 8 * 1024 * 1024, failure: "Records could not be saved" },
    ({ pool, user, payload }) => records.applyBatch(pool, user, collection, payload))],

  ["POST", /^\/api\/mobile\/leaves\/([A-Za-z0-9_.:-]{1,80})\/cancel$/, (request, response, [, id]) => handleApi(request, response, { roles: STAFF_APP },
    ({ pool, user }) => staffApp.cancelLeave(pool, user, id))],
  ["GET", /^\/api\/mobile\/documents\/([A-Za-z0-9-]{1,40})\/pdf$/, (request, response, [, id]) => handleApi(request, response, { roles: STAFF_APP },
    async ({ pool, user }) => {
      const data = await staffApp.documentData(pool, user, id);
      const buffer = data.kind === "offer-letter" ? await pdf.offerLetter(data.staff) : await pdf.payslip(data.staff, data.payroll, data.payment);
      return pdfResult(buffer, safeFileName(`vellora-${id}.pdf`));
    })],

  ["GET", /^\/api\/mobile\/homework\/files\/([0-9a-f-]{36})$/, (request, response, [, id]) => handleApi(request, response, { roles: [...ALL_MOBILE, ...ADMINS] },
    async ({ pool, user }) => {
      const file = await homework.readFile(pool, user, id);
      return new FileResult(file.buffer, file.contentType, { cache: "private, max-age=86400" });
    })],
  ["POST", /^\/api\/mobile\/homework\/([0-9a-f-]{36})\/status$/, (request, response, [, id]) => handleApi(request, response, { roles: ALL_MOBILE, body: true },
    ({ pool, user, payload }) => homework.setStatus(pool, user, id, payload))],
  ["GET", /^\/api\/mobile\/homework\/([0-9a-f-]{36})\/status$/, (request, response, [, id]) => handleApi(request, response, { roles: [...TEACHERS, ...ADMINS] },
    ({ pool, user }) => homework.classStatus(pool, user, id))],
  ["GET", /^\/api\/mobile\/office\/students\/([A-Za-z0-9_.:-]{1,64})$/, (request, response, [, id]) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => office.studentDetail(pool, user, id))],
  ["POST", /^\/api\/mobile\/office\/leaves\/([A-Za-z0-9_.:-]{1,80})$/, (request, response, [, id]) => handleApi(request, response, { roles: ADMINS, body: true },
    ({ pool, user, payload }) => office.reviewLeave(pool, user, id, payload))],
  ["POST", /^\/api\/mobile\/office\/holidays\/([A-Za-z0-9_.:-]{1,80})\/delete$/, (request, response, [, id]) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => office.deleteHoliday(pool, user, id))],
  ["POST", /^\/api\/mobile\/homework\/([0-9a-f-]{36})\/delete$/, (request, response, [, id]) => handleApi(request, response, { roles: [...TEACHERS, ...ADMINS] },
    ({ pool, user }) => homework.remove(pool, user, id))],

  ["GET", /^\/api\/mobile\/children\/([A-Za-z0-9_.:-]{1,64})$/, (request, response, [, id]) => handleApi(request, response, { roles: ALL_MOBILE },
    ({ pool, user }) => parents.childDetail(pool, user, id))],
  ["GET", /^\/api\/mobile\/messages\/([A-Za-z0-9_.:-]{1,64})$/, (request, response, [, id]) => handleApi(request, response, { roles: ALL_MOBILE },
    ({ pool, user }) => messages.conversation(pool, user, id))],
  ["POST", /^\/api\/mobile\/messages\/([A-Za-z0-9_.:-]{1,64})$/, (request, response, [, id]) => handleApi(request, response,
    { roles: ALL_MOBILE, body: true, failure: "The message could not be sent" },
    ({ pool, user, payload }) => messages.send(pool, user, id, payload))],
  ["GET", /^\/api\/certificates\/(\d{1,10})\/pdf$/, (request, response, [, id]) => handleApi(request, response, { roles: ADMINS },
    async ({ pool, user }) => {
      const result = await certificates.pdf(pool, user, id);
      return pdfResult(result.buffer, safeFileName(result.fileName));
    })],
  ["POST", /^\/api\/mobile\/office\/staff\/([A-Za-z0-9_.:-]{1,64})\/password$/, (request, response, [, id]) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => logins.issueStaffPassword(pool, user, id))],
  ["GET", /^\/api\/receipts\/([A-Za-z0-9_.:-]{1,80})\/pdf$/, (request, response, [, id]) => handleApi(request, response, { roles: ADMINS },
    async ({ pool, user }) => {
      const { student, receipt } = await office.receiptData(pool, user, id);
      return pdfResult(await pdf.feeReceipt(student, receipt), safeFileName(`vellora-receipt-${receipt.receiptNumber || receipt.id}.pdf`));
    })],
  ["POST", /^\/api\/admissions\/([0-9a-f-]{36})$/,(request, response, [, id]) => handleApi(request, response, { roles: ADMINS, body: true },
    ({ pool, user, payload }) => admissions.update(pool, user, id, payload))],
  ["POST", /^\/api\/admissions\/([0-9a-f-]{36})\/admit$/, (request, response, [, id]) => handleApi(request, response,
    { roles: ADMINS, body: true, failure: "The child could not be admitted" },
    ({ pool, user, payload }) => admissions.admit(pool, user, id, payload))],
  ["GET", /^\/api\/inventory\/items\/([0-9a-f-]{36})$/, (request, response, [, id]) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => inventory.item(pool, user, id))],
  ["POST", /^\/api\/inventory\/items\/([0-9a-f-]{36})\/move$/, (request, response, [, id]) => handleApi(request, response, { roles: ADMINS, body: true },
    ({ pool, user, payload }) => inventory.move(pool, user, id, payload))],
  ["POST", /^\/api\/inventory\/items\/([0-9a-f-]{36})\/delete$/, (request, response, [, id]) => handleApi(request, response, { roles: ADMINS },
    ({ pool, user }) => inventory.removeItem(pool, user, id))],
  ["POST", /^\/api\/marketing\/campaigns\/([0-9a-f-]{36})\/archive$/, (request, response, [, id]) => handleApi(request, response, { roles: MARKETERS, body: true },
    ({ pool, user, payload }) => marketing.setArchived(pool, user, id, payload?.archived !== false, siteOrigin(request)))],
  ["POST", /^\/api\/marketing\/campaigns\/([0-9a-f-]{36})\/delete$/, (request, response, [, id]) => handleApi(request, response, { roles: MARKETERS },
    ({ pool, user }) => marketing.remove(pool, user, id))],
  ["POST", /^\/api\/marketing\/campaigns\/([0-9a-f-]{36})\/poster$/, (request, response, [, id]) => handleApi(request, response,
    { roles: MARKETERS, body: true, bodyLimit: 10 * 1024 * 1024, failure: "The poster could not be saved" },
    ({ pool, user, payload }) => marketing.savePoster(pool, user, id, payload))],
  ["GET", /^\/api\/marketing\/campaigns\/([0-9a-f-]{36})\/poster$/, (request, response, [, id]) => handleApi(request, response, { roles: MARKETERS },
    async ({ pool, user }) => {
      const file = await marketing.posterFile(pool, user, id);
      return new FileResult(file.buffer, "image/jpeg", { cache: "private, no-cache" });
    })],
  ["GET", /^\/api\/marketing\/photos\/([0-9a-f-]{36})$/, (request, response, [, id]) => handleApi(request, response, { roles: MARKETERS },
    async ({ pool, user }) => new FileResult(await marketing.photoFile(pool, user, id), "image/jpeg", { cache: "private, max-age=86400" }))],
  ["POST", /^\/api\/marketing\/photos\/([0-9a-f-]{36})\/delete$/, (request, response, [, id]) => handleApi(request, response, { roles: MARKETERS },
    ({ pool, user }) => marketing.removePhoto(pool, user, id))],
  ["POST", /^\/api\/marketing\/campaigns\/([0-9a-f-]{36})\/render$/, (request, response, [, id]) => handleApi(request, response,
    { roles: MARKETERS, failure: "The poster could not be drawn" },
    ({ pool, user }) => marketing.renderPoster(pool, user, id, siteOrigin(request)))],
  ["POST", /^\/api\/marketing\/ai\/([0-9a-f-]{36})\/pick$/, (request, response, [, id]) => handleApi(request, response, { roles: MARKETERS },
    async ({ pool, user }) => {
      await marketing.assertOffice(pool, user);
      return posterAi.pick(pool, id);
    })],
  ["GET", /^\/api\/marketing\/ai\/([0-9a-f-]{36})\/image$/, (request, response, [, id]) => handleApi(request, response, { roles: MARKETERS },
    async ({ pool, user }) => {
      await marketing.assertOffice(pool, user);
      const file = await posterAi.image(pool, id);
      return new FileResult(file.buffer, "image/jpeg", { fileName: file.fileName, cache: "private, max-age=86400" });
    })],
  ["POST", /^\/api\/mobile\/office\/staff\/([A-Za-z0-9_.:-]{1,64})\/marketing$/, (request, response, [, id]) => handleApi(request, response, { roles: ADMINS, body: true },
    ({ pool, user, payload }) => logins.setMarketingAccess(pool, user, id, payload?.allowed === true))],
  ["GET", /^\/api\/backups\/(vellora-\d{4}-\d{2}-\d{2}_\d{4}\.tar\.gz)$/, (request, response, [, name]) => handleApi(request, response, { roles: WEB_LOGIN_ROLES },
    async () => {
      const file = backups.filePath(name);
      if (!file) throw new office.NotFoundError("Backup not found");
      return new StreamResult(file, "application/gzip", name);
    })],

  ["GET", /^\/api\/mobile\/children\/([A-Za-z0-9_.:-]{1,64})\/attendance$/, (request, response, [, id]) => handleApi(request, response, { roles: ALL_MOBILE },
    async ({ pool, user }) => {
      const student = await parents.ownChild(pool, user, id);
      return studentAttendance.forChild(pool, student.id, queryOf(request).get("month"));
    })],
  ["GET", /^\/api\/mobile\/children\/([A-Za-z0-9_.:-]{1,64})\/fee-statement\/pdf$/, (request, response, [, id]) => handleApi(request, response, { roles: ALL_MOBILE },
    async ({ pool, user }) => {
      const student = await parents.ownChild(pool, user, id);
      return pdfResult(await pdf.feeStatement(student), safeFileName(`vellora-fees-${student.name}.pdf`));
    })],
  ["GET", /^\/api\/mobile\/children\/([A-Za-z0-9_.:-]{1,64})\/receipts\/([A-Za-z0-9_.:-]{1,80})\/pdf$/, (request, response, [, id, receiptId]) => handleApi(request, response, { roles: ALL_MOBILE },
    async ({ pool, user }) => {
      const { student, receipt } = await parents.receiptData(pool, user, id, receiptId);
      return pdfResult(await pdf.feeReceipt(student, receipt), safeFileName(`vellora-receipt-${receipt.receiptNumber || receipt.id}.pdf`));
    })],
];

const findRoute = (method, apiPath) => {
  const exact = routes.get(`${method} ${apiPath}`);
  if (exact) return exact;
  for (const [routeMethod, pattern, handler] of patternRoutes) {
    if (routeMethod !== method) continue;
    const match = pattern.exec(apiPath);
    if (match) return (request, response) => handler(request, response, match);
  }
  return null;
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

  const route = findRoute(request.method, apiPath);
  if (route) {
    await route(request, response);
    return;
  }

  if (apiPath.startsWith("/api/")) {
    sendJson(response, 404, { error: "Not found" });
    return;
  }

  // A campaign's tracking link (poster QR code): count the visit, then open
  // the website with the enquiry form, which remembers the campaign.
  const goMatch = /^\/go\/([A-Za-z0-9]{4,12})\/?$/.exec(apiPath);
  if (goMatch && (request.method === "GET" || request.method === "HEAD")) {
    let code = null;
    const pool = db.getPool();
    if (pool && request.method === "GET") {
      try {
        code = await marketing.visit(pool, goMatch[1], {
          address: auth.clientAddress(request, trustProxy),
          userAgent: String(request.headers["user-agent"] || ""),
        });
      } catch (error) {
        console.error("Campaign link visit failed:", error.message);
      }
    }
    response.writeHead(302, { Location: code ? `/?c=${code}#enquiry` : "/", "Cache-Control": "no-store" });
    response.end();
    return;
  }

  // The Marketing Agent console: website administrators signed in to the portal.
  if (marketingAgent.handle(request, response, {
    isAllowed: async (incoming) => {
      const pool = db.getPool();
      return Boolean(pool && (await auth.authorize(pool, incoming, WEB_LOGIN_ROLES)).user);
    },
  })) {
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
  const pool = db.getPool();
  if (pool) {
    students.backfillParentMobiles(pool)
      .then((filled) => { if (filled) console.log(`Linked ${filled} students to their parents' mobile numbers`); })
      .catch((error) => console.error("Linking students to parents' mobile numbers failed:", error.message));
  }
  reminders.start(db.getPool);
  backups.start(db.getPool);
  posterAi.startSchedule(db.getPool);
});
