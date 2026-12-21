// Notifications in the mobile app: an inbox for everyone, phone push through
// Firebase (fcm.js), notices that the principal or office send to everyone,
// all parents, all staff or one class, and class notices from the class's
// teacher. The 8 PM homework reminder (reminders.js) sends personal ones.
const crypto = require("node:crypto");
const fcm = require("./fcm");
const { ValidationError } = require("./students");

const OFFICE_ROLES = ["superadmin", "admin", "principal"];
const TEACHER_ROLES = ["teacher", "assistant_teacher"];
const STAFF_ROLES = ["principal", "teacher", "assistant_teacher", "staff"];
const APP_ROLES = ["principal", "teacher", "assistant_teacher", "staff", "parent"];
const SEND_AUDIENCES = ["all", "parents", "staff", "class"];
const INBOX_DAYS = 90;
const MAX_TITLE = 120;
const MAX_BODY = 1000;

const isOffice = (user) => OFFICE_ROLES.includes(user?.role);
const isTeacher = (user) => TEACHER_ROLES.includes(user?.role);
const parseData = (value) => (value === null || value === undefined ? null : typeof value === "string" ? JSON.parse(value) : value);

// Classes whose notices the user gets: a teacher's own class and the classes
// of the user's children.
async function classesOf(pool, user) {
  const classes = new Set();
  if (isTeacher(user) && user.assigned_class) classes.add(user.assigned_class);
  if (user?.mobile) {
    const [rows] = await pool.query(
      "SELECT DISTINCT class_name FROM portal_students WHERE (parent_mobile = ? OR parent_mobile_2 = ?) AND class_name <> ''",
      [user.mobile, user.mobile]
    );
    for (const row of rows) classes.add(row.class_name);
  }
  return [...classes];
}

async function isParent(pool, user) {
  if (user?.role === "parent") return true;
  if (!user?.mobile) return false;
  const [rows] = await pool.query("SELECT 1 FROM portal_students WHERE parent_mobile = ? OR parent_mobile_2 = ? LIMIT 1", [user.mobile, user.mobile]);
  return rows.length > 0;
}

// The SQL condition (and its parameters) for notifications the user gets.
async function visibility(pool, user) {
  const parts = ["n.audience = 'all'", "(n.audience = 'user' AND n.user_id = ?)"];
  const params = [user.id];
  if (await isParent(pool, user)) parts.push("n.audience = 'parents'");
  if (STAFF_ROLES.includes(user.role)) parts.push("n.audience = 'staff'");
  const classes = await classesOf(pool, user);
  if (classes.length) {
    parts.push("(n.audience = 'class' AND n.class_name IN (?))");
    params.push(classes);
  }
  if (isOffice(user) || isTeacher(user)) {
    parts.push("n.created_by = ?");
    params.push(user.id);
  }
  return { where: `(${parts.join(" OR ")}) AND n.created_at >= DATE_SUB(NOW(), INTERVAL ${INBOX_DAYS} DAY)`, params };
}

const view = (row, userId) => ({
  id: row.id,
  audience: row.audience,
  className: row.class_name || null,
  kind: row.kind,
  title: row.title,
  body: row.body,
  data: parseData(row.data),
  from: row.sender || "Vellora Preschool",
  sentByMe: row.created_by === userId,
  createdAt: row.created_at,
});

// The user's notifications, newest first, and how many arrived since they
// last opened the inbox.
async function inbox(pool, user, { limit = 100 } = {}) {
  const { where, params } = await visibility(pool, user);
  const [rows] = await pool.query(
    "SELECT n.id, n.audience, n.class_name, n.kind, n.title, n.body, n.data, n.created_by, n.created_at, u.full_name AS sender "
      + `FROM notifications n LEFT JOIN users u ON u.id = n.created_by WHERE ${where} ORDER BY n.created_at DESC LIMIT ?`,
    [...params, Math.min(200, Math.max(1, Number(limit) || 100))]
  );
  const [seen] = await pool.query("SELECT notifications_seen_at FROM users WHERE id = ? LIMIT 1", [user.id]);
  const seenAt = seen[0]?.notifications_seen_at ? new Date(seen[0].notifications_seen_at).getTime() : 0;
  const notifications = rows.map((row) => ({ ...view(row, user.id), unread: row.created_by !== user.id && new Date(row.created_at).getTime() > seenAt }));
  return { notifications, unread: notifications.filter((item) => item.unread).length };
}

async function unreadCount(pool, user) {
  const { where, params } = await visibility(pool, user);
  const [rows] = await pool.query(
    "SELECT COUNT(*) AS unread FROM notifications n JOIN users me ON me.id = ? "
      + `WHERE ${where} AND (n.created_by IS NULL OR n.created_by <> me.id) AND (me.notifications_seen_at IS NULL OR n.created_at > me.notifications_seen_at)`,
    [user.id, ...params]
  );
  return { unread: Number(rows[0]?.unread) || 0 };
}

async function markSeen(pool, user) {
  await pool.query("UPDATE users SET notifications_seen_at = NOW(3) WHERE id = ?", [user.id]);
  return { unread: 0 };
}

// Ids of active app users a notification goes to.
async function recipients(pool, { audience, className = null, userId = null }) {
  const roles = audience === "staff" ? STAFF_ROLES : APP_ROLES;
  let rows;
  if (audience === "user") {
    [rows] = await pool.query("SELECT id FROM users WHERE id = ? AND is_active = TRUE", [userId]);
  } else if (audience === "all" || audience === "staff") {
    [rows] = await pool.query("SELECT id FROM users WHERE is_active = TRUE AND role IN (?)", [roles]);
  } else if (audience === "parents") {
    [rows] = await pool.query(
      "SELECT id FROM users WHERE is_active = TRUE AND role IN (?) AND (role = 'parent' OR mobile IN "
        + "(SELECT parent_mobile FROM portal_students WHERE parent_mobile IS NOT NULL UNION SELECT parent_mobile_2 FROM portal_students WHERE parent_mobile_2 IS NOT NULL))",
      [roles]
    );
  } else {
    [rows] = await pool.query(
      "SELECT id FROM users WHERE is_active = TRUE AND role IN (?) AND ((role IN (?) AND assigned_class = ?) OR mobile IN "
        + "(SELECT parent_mobile FROM portal_students WHERE class_name = ? AND parent_mobile IS NOT NULL "
        + "UNION SELECT parent_mobile_2 FROM portal_students WHERE class_name = ? AND parent_mobile_2 IS NOT NULL))",
      [roles, TEACHER_ROLES, className, className, className]
    );
  }
  return rows.map((row) => row.id);
}

// Pushes a saved notification to its recipients' phones (all but the
// sender) and forgets phones Firebase reports as gone. { phones, sent }.
async function push(pool, notification, options) {
  const userIds = (await recipients(pool, notification)).filter((id) => id !== notification.createdBy);
  return pushToUsers(pool, userIds, {
    title: notification.title,
    body: notification.body,
    data: { notificationId: notification.id, kind: notification.kind, ...(notification.data || {}) },
  }, options);
}

// Pushes a message ({ title, body, data }) to these users' phones only (no
// inbox entry). { phones, sent }.
async function pushToUsers(pool, userIds, message, { sendToTokens = fcm.sendToTokens } = {}) {
  if (!userIds.length) return { phones: 0, sent: 0 };
  const [tokenRows] = await pool.query("SELECT token FROM push_tokens WHERE user_id IN (?)", [userIds]);
  if (!tokenRows.length) return { phones: 0, sent: 0 };
  const result = await sendToTokens(tokenRows.map((row) => row.token), message);
  if (result.deadTokens.length) await pool.query("DELETE FROM push_tokens WHERE token IN (?)", [result.deadTokens]);
  return { phones: tokenRows.length, sent: result.sent };
}

// Saves a notification and pushes it. Push failures never lose the
// notification: it stays in the inbox.
async function deliver(pool, notification, options) {
  const record = { id: crypto.randomUUID(), kind: "notice", className: null, userId: null, data: null, createdBy: null, ...notification };
  await pool.query(
    "INSERT INTO notifications (id, audience, class_name, user_id, kind, title, body, data, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [record.id, record.audience, record.className, record.userId, record.kind, record.title, record.body, record.data ? JSON.stringify(record.data) : null, record.createdBy]
  );
  let pushed = { phones: 0, sent: 0 };
  try {
    pushed = await push(pool, record, options);
  } catch (error) {
    console.error(`Push for notification ${record.id} failed:`, error.message);
  }
  return { id: record.id, ...pushed };
}

const cleanText = (value, max, what) => {
  const text = String(value ?? "").trim();
  if (!text) throw new ValidationError(`Please write the ${what}`);
  if (text.length > max) throw new ValidationError(`The ${what} can be at most ${max} characters`);
  return text;
};

// body: { audience: all | parents | staff | class, className, title, message }.
// A teacher sends to their own class only.
async function send(pool, user, body, options) {
  const audience = String(body?.audience ?? (isTeacher(user) ? "class" : ""));
  if (!SEND_AUDIENCES.includes(audience)) throw new ValidationError("Choose who gets the notification");
  let className = null;
  if (isTeacher(user)) {
    if (audience !== "class") throw new ValidationError("Teachers can send notifications to their own class only");
    if (!user.assigned_class) throw new ValidationError("You have no class assigned. Please contact the school office.");
    className = user.assigned_class;
  } else if (!isOffice(user)) {
    throw new ValidationError("Only the principal, the office and teachers can send notifications");
  } else if (audience === "class") {
    className = String(body?.className ?? "").trim();
    if (!className) throw new ValidationError("Choose a class");
    const [rows] = await pool.query("SELECT 1 FROM portal_students WHERE class_name = ? LIMIT 1", [className]);
    if (!rows.length) throw new ValidationError(`There are no students in ${className}`);
  }
  const title = cleanText(body?.title, MAX_TITLE, "title");
  const message = cleanText(body?.message, MAX_BODY, "message");
  const result = await deliver(pool, { audience, className, title, body: message, createdBy: user.id }, options);
  return { notification: { id: result.id, audience, className, title, body: message }, phones: result.phones, sent: result.sent, pushEnabled: fcm.isConfigured() };
}

// Notices sent in the last 90 days (not personal reminders), newest first,
// for the office's list on the website, with today's reminder counts.
async function sent(pool, user) {
  if (!isOffice(user)) throw new ValidationError("Only the principal and the office can see sent notifications");
  const [rows] = await pool.query(
    "SELECT n.id, n.audience, n.class_name, n.kind, n.title, n.body, n.data, n.created_by, n.created_at, u.full_name AS sender "
      + `FROM notifications n LEFT JOIN users u ON u.id = n.created_by WHERE n.audience <> 'user' AND n.created_at >= DATE_SUB(NOW(), INTERVAL ${INBOX_DAYS} DAY) `
      + "ORDER BY n.created_at DESC LIMIT 100"
  );
  const [reminders] = await pool.query(
    "SELECT kind, COUNT(*) AS count FROM notifications WHERE audience = 'user' AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY) GROUP BY kind"
  );
  return {
    notifications: rows.map((row) => view(row, user.id)),
    remindersLastWeek: Object.fromEntries(reminders.map((row) => [row.kind, Number(row.count) || 0])),
    pushEnabled: fcm.isConfigured(),
  };
}

// Remembers the phone's Firebase token for the signed-in user. A token moves
// to whoever signed in on that phone last.
async function registerToken(pool, user, body) {
  const token = String(body?.token ?? "").trim();
  const platform = String(body?.platform ?? "android").trim().toLowerCase();
  if (!/^[A-Za-z0-9_:.\-]{20,255}$/.test(token)) throw new ValidationError("Invalid push token");
  if (!["android", "ios"].includes(platform)) throw new ValidationError("Invalid platform");
  await pool.query(
    "INSERT INTO push_tokens (token, user_id, platform) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), platform = VALUES(platform), updated_at = NOW()",
    [token, user.id, platform]
  );
  return { registered: true };
}

async function removeToken(pool, user, body) {
  const token = String(body?.token ?? "").trim();
  if (token) await pool.query("DELETE FROM push_tokens WHERE token = ? AND user_id = ?", [token, user.id]);
  return { removed: true };
}

module.exports = {
  OFFICE_ROLES,
  SEND_AUDIENCES,
  classesOf,
  visibility,
  inbox,
  unreadCount,
  markSeen,
  recipients,
  push,
  pushToUsers,
  deliver,
  send,
  sent,
  registerToken,
  removeToken,
};
