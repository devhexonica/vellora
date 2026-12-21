// Student attendance. The class teacher marks each child Present, Absent,
// Late or Leave in the app; the principal and office can mark any class.
// When a child is marked absent for today, their parents get a notification.
// Parents see their child's attendance; the office sees every class.
const notifications = require("./notifications");
const { ValidationError } = require("./students");

const STATUSES = ["present", "absent", "late", "leave"];
const OFFICE_ROLES = ["superadmin", "admin", "principal"];
const TEACHER_ROLES = ["teacher", "assistant_teacher"];
const CLASSES = ["Playgroup", "Nursery", "Jr.KG", "Sr.KG"];
const TEACHER_EDIT_DAYS = 7;
const TIME_ZONE = "Asia/Kolkata";
const DAY_MS = 86_400_000;

const isOffice = (user) => OFFICE_ROLES.includes(user?.role);
const todayIso = (now = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(now);
const isIsoDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const isMonth = (value) => typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
const monthDays = (month) => {
  const [year, number] = month.split("-").map(Number);
  return new Date(Date.UTC(year, number, 0)).getUTCDate();
};
const dateText = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }
  return String(value).slice(0, 10);
};
const parseData = (value) => (typeof value === "string" ? JSON.parse(value) : value);
const firstName = (name) => String(name || "").trim().split(/\s+/)[0] || "Your child";
const dayLabel = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" });

// The class the user may mark: a teacher's own class; the office any class.
function classFor(user, requested) {
  if (TEACHER_ROLES.includes(user?.role)) {
    if (!user.assigned_class) throw new ValidationError("You have no class assigned. Please contact the school office.");
    return user.assigned_class;
  }
  if (!isOffice(user)) throw new ValidationError("Only teachers and the office can see class attendance");
  const className = String(requested ?? "").trim();
  if (!className) throw new ValidationError("Choose a class");
  return className;
}

async function classStudents(pool, className) {
  const [rows] = await pool.query(
    "SELECT id, name, roll_number, parent_mobile, parent_mobile_2, data FROM portal_students WHERE class_name = ? ORDER BY roll_number + 0, roll_number, name",
    [className]
  );
  return rows.map((row) => {
    const data = parseData(row.data) || {};
    return {
      id: row.id,
      name: row.name,
      rollNumber: row.roll_number || "",
      photoUrl: data.photoUrl || null,
      parentMobiles: [row.parent_mobile, row.parent_mobile_2].filter(Boolean),
    };
  });
}

// A class's attendance for a day (default today).
async function forClass(pool, user, { className, date } = {}, now = new Date()) {
  const chosenClass = classFor(user, className);
  const today = todayIso(now);
  const day = isIsoDate(date) ? date : today;
  if (day > today) throw new ValidationError("You cannot mark attendance for a future date");
  const list = await classStudents(pool, chosenClass);
  const [rows] = await pool.query("SELECT student_id, status, note FROM class_attendance WHERE class_name = ? AND att_date = ?", [chosenClass, day]);
  const marks = new Map(rows.map((row) => [row.student_id, row]));
  const students = list.map(({ parentMobiles, ...student }) => ({
    ...student,
    status: marks.get(student.id)?.status || null,
    note: marks.get(student.id)?.note || "",
  }));
  const count = (status) => students.filter((student) => student.status === status).length;
  return {
    className: chosenClass,
    date: day,
    today,
    canEdit: isOffice(user) || daysBetween(day, today) <= TEACHER_EDIT_DAYS,
    statuses: STATUSES,
    students,
    summary: { present: count("present"), absent: count("absent"), late: count("late"), leave: count("leave"), notMarked: count(null), total: students.length },
  };
}

// Saves a class's attendance. body: { className, date, entries: [{ studentId,
// status, note }] }. Parents of children newly marked absent today are told.
async function save(pool, user, body, now = new Date(), options) {
  const chosenClass = classFor(user, body?.className);
  const today = todayIso(now);
  const day = body?.date === undefined || body?.date === "" ? today : String(body.date);
  if (!isIsoDate(day)) throw new ValidationError("Choose a valid date");
  if (day > today) throw new ValidationError("You cannot mark attendance for a future date");
  if (!isOffice(user) && daysBetween(day, today) > TEACHER_EDIT_DAYS) {
    throw new ValidationError(`Teachers can change attendance for the last ${TEACHER_EDIT_DAYS} days only. Please ask the office.`);
  }
  const entries = body?.entries;
  if (!Array.isArray(entries) || !entries.length) throw new ValidationError("Mark at least one student");
  if (entries.length > 200) throw new ValidationError("Too many students");
  const list = await classStudents(pool, chosenClass);
  const byId = new Map(list.map((student) => [student.id, student]));
  for (const entry of entries) {
    if (!byId.has(entry?.studentId)) throw new ValidationError(`A student is not in ${chosenClass}`);
    if (!STATUSES.includes(entry?.status)) throw new ValidationError("Status must be present, absent, late or leave");
    if (String(entry?.note ?? "").length > 200) throw new ValidationError("A note can be at most 200 characters");
  }
  const [previousRows] = await pool.query("SELECT student_id, status FROM class_attendance WHERE class_name = ? AND att_date = ?", [chosenClass, day]);
  const previous = new Map(previousRows.map((row) => [row.student_id, row.status]));
  for (const entry of entries) {
    const note = String(entry.note ?? "").trim() || null;
    await pool.query(
      "INSERT INTO class_attendance (student_id, att_date, class_name, status, note, marked_by) VALUES (?, ?, ?, ?, ?, ?) "
        + "ON DUPLICATE KEY UPDATE class_name = VALUES(class_name), status = VALUES(status), note = VALUES(note), marked_by = VALUES(marked_by)",
      [entry.studentId, day, chosenClass, entry.status, note, user.id]
    );
  }
  let alerted = 0;
  if (day === today) {
    for (const entry of entries) {
      if (entry.status !== "absent" || previous.get(entry.studentId) === "absent") continue;
      alerted += await alertParents(pool, byId.get(entry.studentId), day, options);
    }
  }
  return { saved: entries.length, alerted, attendance: await forClass(pool, user, { className: chosenClass, date: day }, now) };
}

async function alertParents(pool, student, day, options) {
  if (!student.parentMobiles.length) return 0;
  const [parents] = await pool.query(
    "SELECT id FROM users WHERE mobile IN (?) AND is_active = TRUE AND role IN ('parent', 'principal', 'teacher', 'assistant_teacher', 'staff')",
    [student.parentMobiles]
  );
  for (const parent of parents) {
    await notifications.deliver(pool, {
      audience: "user",
      userId: parent.id,
      kind: "attendance",
      title: `${firstName(student.name)} is marked absent today`,
      body: `${student.name} was marked absent on ${dayLabel(day)}. If this is wrong, please message the class teacher.`,
      data: { studentId: student.id, date: day },
    }, options);
  }
  return parents.length;
}

// One child's attendance for a month (default this month).
async function forChild(pool, studentId, month, now = new Date()) {
  const chosen = isMonth(month) ? month : todayIso(now).slice(0, 7);
  const [rows] = await pool.query(
    "SELECT att_date, status, note FROM class_attendance WHERE student_id = ? AND att_date BETWEEN ? AND ? ORDER BY att_date",
    [studentId, `${chosen}-01`, `${chosen}-${monthDays(chosen)}`]
  );
  const days = rows.map((row) => ({ date: dateText(row.att_date), status: row.status, note: row.note || "" }));
  const count = (status) => days.filter((day) => day.status === status).length;
  const marked = days.length;
  return {
    month: chosen,
    days,
    summary: { present: count("present"), absent: count("absent"), late: count("late"), leave: count("leave"), marked, percent: marked ? Math.round(((count("present") + count("late")) / marked) * 100) : null },
  };
}

// Every class on a day: counts per class (office).
async function overview(pool, user, date, now = new Date()) {
  if (!isOffice(user)) throw new ValidationError("Only the principal and the office can see all classes");
  const day = isIsoDate(date) ? date : todayIso(now);
  const [students] = await pool.query("SELECT class_name, COUNT(*) AS total FROM portal_students GROUP BY class_name");
  const [marks] = await pool.query("SELECT class_name, status, COUNT(*) AS n FROM class_attendance WHERE att_date = ? GROUP BY class_name, status", [day]);
  const names = [...new Set([...CLASSES, ...students.map((row) => row.class_name).filter(Boolean)])];
  return {
    date: day,
    classes: names.map((className) => {
      const total = Number(students.find((row) => row.class_name === className)?.total) || 0;
      const count = (status) => Number(marks.find((row) => row.class_name === className && row.status === status)?.n) || 0;
      const marked = STATUSES.reduce((sum, status) => sum + count(status), 0);
      return { className, total, present: count("present"), absent: count("absent"), late: count("late"), leave: count("leave"), notMarked: Math.max(0, total - marked) };
    }).filter((entry) => entry.total || CLASSES.includes(entry.className)),
  };
}

// A class's monthly register: students with a status per day (office).
async function register(pool, user, { className, month } = {}, now = new Date()) {
  const chosenClass = classFor(user, className);
  const chosen = isMonth(month) ? month : todayIso(now).slice(0, 7);
  const list = await classStudents(pool, chosenClass);
  const [rows] = await pool.query(
    "SELECT student_id, att_date, status FROM class_attendance WHERE class_name = ? AND att_date BETWEEN ? AND ?",
    [chosenClass, `${chosen}-01`, `${chosen}-${monthDays(chosen)}`]
  );
  const days = monthDays(chosen);
  return {
    className: chosenClass,
    month: chosen,
    days,
    students: list.map((student) => {
      const mine = rows.filter((row) => row.student_id === student.id);
      const byDay = {};
      for (const row of mine) byDay[Number(dateText(row.att_date).slice(8))] = row.status;
      const present = mine.filter((row) => row.status === "present" || row.status === "late").length;
      return { id: student.id, name: student.name, rollNumber: student.rollNumber, byDay, present, absent: mine.filter((row) => row.status === "absent").length, marked: mine.length };
    }),
  };
}

module.exports = { STATUSES, TEACHER_EDIT_DAYS, classFor, forClass, save, forChild, overview, register };
