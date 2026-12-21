// Messages between a child's parents and the class teacher: one conversation
// per child. Both parents and the class teachers take part; the principal and
// the office can read (and write in) every conversation, and parents are told
// so. A new message pops up on the other side's phones.
const crypto = require("node:crypto");
const notifications = require("./notifications");
const students = require("./students");

const { ValidationError } = students;
const OFFICE_ROLES = ["superadmin", "admin", "principal"];
const TEACHER_ROLES = ["teacher", "assistant_teacher"];
const MAX_LENGTH = 2000;
const PAGE = 200;

class NotFoundError extends Error {}

const isOffice = (user) => OFFICE_ROLES.includes(user?.role);
const isTeacher = (user) => TEACHER_ROLES.includes(user?.role);
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "";

// The user's part in a child's conversation: "teacher", "parent" or "office".
function roleIn(user, student) {
  if (isTeacher(user) && user.assigned_class && user.assigned_class === student.className) return "teacher";
  if (user?.mobile && student.parentMobiles.includes(user.mobile)) return "parent";
  if (isOffice(user)) return "office";
  return null;
}

async function studentFor(pool, user, studentId) {
  const student = typeof studentId === "string" ? await students.getStudent(pool, studentId) : null;
  const role = student ? roleIn(user, student) : null;
  if (!role) throw new NotFoundError("Conversation not found");
  return { student, role };
}

// Students whose conversations the user sees.
async function visibleStudents(pool, user) {
  const seen = new Map();
  const add = (row) => {
    const data = typeof row.data === "string" ? JSON.parse(row.data) : row.data;
    if (data?.id && !seen.has(data.id)) seen.set(data.id, { id: data.id, name: data.name, className: data.className || "" });
  };
  if (user?.mobile) for (const child of await students.childrenOf(pool, user)) add({ data: child });
  if (isTeacher(user) && user.assigned_class) {
    const [rows] = await pool.query("SELECT data FROM portal_students WHERE class_name = ? ORDER BY name", [user.assigned_class]);
    rows.forEach(add);
  }
  if (isOffice(user)) {
    const [rows] = await pool.query("SELECT s.data FROM portal_students s WHERE s.id IN (SELECT DISTINCT student_id FROM chat_messages) ORDER BY s.name");
    rows.forEach(add);
  }
  return [...seen.values()];
}

async function unreadByStudent(pool, user, ids) {
  if (!ids.length) return new Map();
  const [rows] = await pool.query(
    "SELECT m.student_id, COUNT(*) AS n FROM chat_messages m LEFT JOIN chat_reads r ON r.user_id = ? AND r.student_id = m.student_id "
      + "WHERE m.student_id IN (?) AND (m.sender_id IS NULL OR m.sender_id <> ?) AND (r.read_at IS NULL OR m.created_at > r.read_at) GROUP BY m.student_id",
    [user.id, ids, user.id]
  );
  return new Map(rows.map((row) => [row.student_id, Number(row.n) || 0]));
}

// Conversations for the user's children / class / (office) any with
// messages, with the last message and unread count, newest first.
async function threads(pool, user) {
  const list = await visibleStudents(pool, user);
  const ids = list.map((student) => student.id);
  const last = new Map();
  if (ids.length) {
    const [rows] = await pool.query(
      "SELECT m.student_id, m.body, m.created_at, m.sender_id, m.sender_role FROM chat_messages m "
        + "JOIN (SELECT student_id, MAX(created_at) AS latest FROM chat_messages WHERE student_id IN (?) GROUP BY student_id) x "
        + "ON x.student_id = m.student_id AND x.latest = m.created_at",
      [ids]
    );
    for (const row of rows) last.set(row.student_id, { body: row.body.slice(0, 140), at: row.created_at, fromMe: row.sender_id === user.id, senderRole: row.sender_role });
  }
  const unread = await unreadByStudent(pool, user, ids);
  const result = list.map((student) => ({ studentId: student.id, studentName: student.name, className: student.className, lastMessage: last.get(student.id) || null, unread: unread.get(student.id) || 0 }));
  result.sort((a, b) => (b.lastMessage ? new Date(b.lastMessage.at).getTime() : 0) - (a.lastMessage ? new Date(a.lastMessage.at).getTime() : 0) || a.studentName.localeCompare(b.studentName));
  return { threads: result, unread: result.reduce((sum, thread) => sum + thread.unread, 0) };
}

async function unreadTotal(pool, user) {
  const ids = (await visibleStudents(pool, user)).map((student) => student.id);
  const unread = await unreadByStudent(pool, user, ids);
  return [...unread.values()].reduce((sum, n) => sum + n, 0);
}

const ROLE_LABELS = { parent: "Parent", teacher: "Class teacher", office: "School office" };

// A child's conversation (newest 200 messages, oldest first); marks it read.
async function conversation(pool, user, studentId) {
  const { student, role } = await studentFor(pool, user, studentId);
  const [rows] = await pool.query(
    "SELECT m.id, m.body, m.created_at, m.sender_id, m.sender_role, u.full_name, u.role AS user_role FROM chat_messages m "
      + "LEFT JOIN users u ON u.id = m.sender_id WHERE m.student_id = ? ORDER BY m.created_at DESC LIMIT ?",
    [student.id, PAGE]
  );
  await pool.query(
    "INSERT INTO chat_reads (user_id, student_id, read_at) VALUES (?, ?, NOW(3)) ON DUPLICATE KEY UPDATE read_at = NOW(3)",
    [user.id, student.id]
  );
  const [teachers] = await pool.query(
    "SELECT full_name FROM users WHERE role IN (?) AND assigned_class = ? AND is_active = TRUE ORDER BY full_name",
    [TEACHER_ROLES, student.className]
  );
  return {
    student: { id: student.id, name: student.name, className: student.className || "" },
    myRole: role,
    teachers: teachers.map((row) => row.full_name),
    notice: "The class teacher and the school principal can read these messages.",
    messages: rows.reverse().map((row) => ({
      id: row.id,
      body: row.body,
      createdAt: row.created_at,
      mine: row.sender_id === user.id,
      from: row.full_name || "Vellora",
      role: row.sender_role,
      roleLabel: row.user_role === "principal" ? "Principal" : ROLE_LABELS[row.sender_role] || "",
    })),
  };
}

// Sends a message; it pops up on the other participants' phones (parents
// <-> class teachers; the office is not pushed).
async function send(pool, user, studentId, body, options) {
  const { student, role } = await studentFor(pool, user, studentId);
  const text = String(body?.text ?? "").trim();
  if (!text) throw new ValidationError("Write a message");
  if (text.length > MAX_LENGTH) throw new ValidationError(`A message can be at most ${MAX_LENGTH} characters`);
  const id = crypto.randomUUID();
  await pool.query("INSERT INTO chat_messages (id, student_id, sender_id, sender_role, body) VALUES (?, ?, ?, ?, ?)", [id, student.id, user.id, role, text]);
  await pool.query(
    "INSERT INTO chat_reads (user_id, student_id, read_at) VALUES (?, ?, NOW(3)) ON DUPLICATE KEY UPDATE read_at = NOW(3)",
    [user.id, student.id]
  );
  const [people] = await pool.query(
    "SELECT id FROM users WHERE is_active = TRUE AND id <> ? AND ((role IN (?) AND assigned_class = ?) OR (? AND mobile IN (?)))",
    [user.id, TEACHER_ROLES, student.className || "", student.parentMobiles.length > 0, student.parentMobiles.length ? student.parentMobiles : [""]]
  );
  let pushed = { phones: 0, sent: 0 };
  try {
    const title = role === "parent" ? `${user.full_name || "Parent"} (${firstName(student.name)}'s parent)` : `${user.full_name || "School"} · ${firstName(student.name)}`;
    pushed = await notifications.pushToUsers(pool, people.map((row) => row.id), {
      title,
      body: text.length > 160 ? `${text.slice(0, 157)}…` : text,
      data: { kind: "message", studentId: student.id },
    }, options);
  } catch (error) {
    console.error(`Push for message ${id} failed:`, error.message);
  }
  return { message: { id, body: text, mine: true, role }, pushed };
}

module.exports = { NotFoundError, MAX_LENGTH, roleIn, threads, unreadTotal, conversation, send };
