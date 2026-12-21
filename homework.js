// Homework a teacher posts for their class from the mobile app, with up to
// four photos. Photos are re-encoded as JPEG (which also drops camera and
// location metadata) and kept on the server's disk in UPLOADS_DIR/homework.
// Only the class's teachers, parents of children in the class and
// administrators can see them.
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const sharp = require("sharp");
const { ValidationError } = require("./students");

const ADMIN_ROLES = ["superadmin", "admin", "principal"];
const TEACHER_ROLES = ["teacher", "assistant_teacher"];
const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_EDGE = 1600;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

class NotFoundError extends Error {}

const uploadsRoot = () => path.resolve(process.env.UPLOADS_DIR || path.join(__dirname, "uploads"));
const homeworkDir = () => path.join(uploadsRoot(), "homework");
const isAdmin = (user) => ADMIN_ROLES.includes(user?.role);
const isTeacher = (user) => TEACHER_ROLES.includes(user?.role);
const isIsoDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
// "2026-12-21" -> "2026-12-22"
const nextDay = (date) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
// mysql2 returns DATE columns as local-midnight Date objects.
const dateText = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  }
  return String(value).slice(0, 10);
};
const STATUSES = ["done", "not_yet"];

// Classes the user may see homework for, with the children in each (parents).
async function visibleClasses(pool, user) {
  const classes = new Map();
  if (isTeacher(user) && user.assigned_class) classes.set(user.assigned_class, []);
  if (user?.mobile) {
    const [rows] = await pool.query("SELECT id, name, class_name FROM portal_students WHERE parent_mobile = ? OR parent_mobile_2 = ?", [user.mobile, user.mobile]);
    for (const row of rows) {
      if (!row.class_name) continue;
      if (!classes.has(row.class_name)) classes.set(row.class_name, []);
      classes.get(row.class_name).push({ id: row.id, name: row.name });
    }
  }
  return classes;
}

const decodeImage = (value, index) => {
  const base64 = String(value ?? "").replace(/^data:image\/[a-z+.-]+;base64,/i, "");
  if (!base64 || !/^[A-Za-z0-9+/=\s]+$/.test(base64)) throw new ValidationError(`Photo ${index + 1} is not a valid image`);
  const buffer = Buffer.from(base64, "base64");
  if (buffer.length > MAX_IMAGE_BYTES) throw new ValidationError(`Photo ${index + 1} is larger than 10 MB`);
  return buffer;
};

async function create(pool, user, body, today) {
  const className = isAdmin(user) ? String(body?.className ?? "").trim() : user.assigned_class;
  if (!isAdmin(user) && !isTeacher(user)) throw new ValidationError("Only teachers can post homework");
  if (!className) throw new ValidationError("You have no class assigned. Please contact the school office.");
  const title = String(body?.title ?? "").trim();
  const description = String(body?.description ?? "").trim();
  const date = String(body?.date ?? today);
  const dueDate = body?.dueDate === undefined || body?.dueDate === null || body?.dueDate === "" ? null : String(body.dueDate);
  const images = body?.images ?? [];
  if (!title) throw new ValidationError("Please give the homework a title");
  if (title.length > 150) throw new ValidationError("The title can be at most 150 characters");
  if (description.length > 4000) throw new ValidationError("The description can be at most 4000 characters");
  if (!isIsoDate(date)) throw new ValidationError("Choose a valid date");
  if (dueDate !== null) {
    if (!isIsoDate(dueDate)) throw new ValidationError("Choose a valid due date");
    if (dueDate < date) throw new ValidationError("The due date is before the homework date");
    if (daysBetween(date, dueDate) > 60) throw new ValidationError("The due date can be at most 60 days later");
  }
  if (!Array.isArray(images) || images.length > MAX_IMAGES) throw new ValidationError(`Attach at most ${MAX_IMAGES} photos`);
  if (!images.length && !description) throw new ValidationError("Add a description or at least one photo");

  const encoded = [];
  for (const [index, value] of images.entries()) {
    try {
      const { data, info } = await sharp(decodeImage(value, index), { limitInputPixels: 50_000_000 })
        .rotate()
        .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
        .jpeg({ quality: 80, mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
      encoded.push({ data, width: info.width, height: info.height });
    } catch (error) {
      if (error instanceof ValidationError) throw error;
      throw new ValidationError(`Photo ${index + 1} could not be read as an image`);
    }
  }

  const id = crypto.randomUUID();
  const files = encoded.map((image, position) => ({ ...image, id: crypto.randomUUID(), position }));
  await fs.mkdir(homeworkDir(), { recursive: true });
  const written = [];
  try {
    for (const file of files) {
      const target = path.join(homeworkDir(), `${file.id}.jpg`);
      await fs.writeFile(target, file.data, { flag: "wx" });
      written.push(target);
    }
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.query(
        "INSERT INTO homework (id, class_name, title, description, homework_date, due_date, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [id, className, title, description || null, date, dueDate, user.id]
      );
      for (const file of files) {
        await connection.query(
          "INSERT INTO homework_files (id, homework_id, file_name, width, height, bytes, position) VALUES (?, ?, ?, ?, ?, ?, ?)",
          [file.id, id, `${file.id}.jpg`, file.width, file.height, file.data.length, file.position]
        );
      }
      await connection.commit();
    } catch (error) {
      await connection.rollback().catch(() => {});
      throw error;
    } finally {
      connection.release();
    }
  } catch (error) {
    await Promise.all(written.map((target) => fs.rm(target, { force: true })));
    throw error;
  }
  return { homework: { id, className, title, description, date, dueDate: dueDate || nextDay(date), files: files.map((f) => ({ id: f.id, width: f.width, height: f.height })) } };
}

// Recent homework (newest first) for the classes the user may see; an
// administrator sees every class (or the one asked for). Parents get each of
// their children's done / not yet answer; the class's teachers and the office
// get the count of answers (progress).
async function list(pool, user, { className = null, limit = 50 } = {}) {
  const classes = await visibleClasses(pool, user);
  let wanted = [...classes.keys()];
  if (className) wanted = isAdmin(user) ? [className] : wanted.filter((name) => name === className);
  const allClasses = isAdmin(user) && !className;
  if (!wanted.length && !allClasses) return { homework: [] };
  const [rows] = await pool.query(
    "SELECT h.id, h.class_name, h.title, h.description, h.homework_date, h.due_date, h.created_by, h.created_at, u.full_name AS teacher "
      + `FROM homework h LEFT JOIN users u ON u.id = h.created_by ${allClasses ? "" : "WHERE h.class_name IN (?) "}`
      + "ORDER BY h.homework_date DESC, h.created_at DESC LIMIT ?",
    [...(allClasses ? [] : [wanted]), Math.min(200, Math.max(1, Number(limit) || 50))]
  );
  if (!rows.length) return { homework: [] };
  const ids = rows.map((row) => row.id);
  const [fileRows] = await pool.query(
    "SELECT id, homework_id, width, height FROM homework_files WHERE homework_id IN (?) ORDER BY position",
    [ids]
  );
  const [statusRows] = await pool.query("SELECT homework_id, student_id, status FROM homework_status WHERE homework_id IN (?)", [ids]);
  const statusOf = new Map(statusRows.map((row) => [`${row.homework_id}|${row.student_id}`, row.status]));
  const tracks = (row) => isAdmin(user) || (isTeacher(user) && user.assigned_class === row.class_name);
  const classSizes = new Map();
  const tracked = [...new Set(rows.filter(tracks).map((row) => row.class_name))];
  if (tracked.length) {
    const [sizeRows] = await pool.query("SELECT class_name, COUNT(*) AS total FROM portal_students WHERE class_name IN (?) GROUP BY class_name", [tracked]);
    for (const row of sizeRows) classSizes.set(row.class_name, Number(row.total));
  }
  return {
    homework: rows.map((row) => {
      const date = dateText(row.homework_date);
      const answers = statusRows.filter((status) => status.homework_id === row.id);
      return {
        id: row.id,
        className: row.class_name,
        title: row.title,
        description: row.description || "",
        date,
        dueDate: dateText(row.due_date) || nextDay(date),
        teacher: row.teacher || "",
        postedAt: row.created_at,
        canDelete: isAdmin(user) || row.created_by === user.id || (isTeacher(user) && user.assigned_class === row.class_name),
        children: (classes.get(row.class_name) || []).map((child) => ({ ...child, status: statusOf.get(`${row.id}|${child.id}`) || null })),
        progress: tracks(row)
          ? {
            done: answers.filter((status) => status.status === "done").length,
            notYet: answers.filter((status) => status.status === "not_yet").length,
            total: classSizes.get(row.class_name) || 0,
          }
          : null,
        files: fileRows.filter((file) => file.homework_id === row.id).map((file) => ({ id: file.id, width: file.width, height: file.height })),
      };
    }),
  };
}

// A parent's answer for one of their children: body { studentId, status }
// with status "done" or "not_yet".
async function setStatus(pool, user, homeworkId, body) {
  if (!UUID.test(String(homeworkId))) throw new NotFoundError("Homework not found");
  const status = String(body?.status ?? "");
  if (!STATUSES.includes(status)) throw new ValidationError("status must be done or not_yet");
  const studentId = String(body?.studentId ?? "");
  const [rows] = await pool.query("SELECT class_name FROM homework WHERE id = ? LIMIT 1", [homeworkId]);
  if (!rows[0]) throw new NotFoundError("Homework not found");
  const children = (await visibleClasses(pool, user)).get(rows[0].class_name) || [];
  if (!user?.mobile || !children.some((child) => child.id === studentId)) throw new NotFoundError("Child not found in this class");
  await pool.query(
    "INSERT INTO homework_status (homework_id, student_id, status, updated_by) VALUES (?, ?, ?, ?) "
      + "ON DUPLICATE KEY UPDATE status = VALUES(status), updated_by = VALUES(updated_by)",
    [homeworkId, studentId, status, user.id]
  );
  return { homeworkId, studentId, status };
}

// Every student of the homework's class with their parent's answer, for the
// class's teachers and the office.
async function classStatus(pool, user, homeworkId) {
  if (!UUID.test(String(homeworkId))) throw new NotFoundError("Homework not found");
  const [rows] = await pool.query("SELECT id, class_name, title, homework_date, due_date FROM homework WHERE id = ? LIMIT 1", [homeworkId]);
  const row = rows[0];
  if (!row || !(isAdmin(user) || (isTeacher(user) && user.assigned_class === row.class_name))) throw new NotFoundError("Homework not found");
  const [studentRows] = await pool.query(
    "SELECT s.id, s.name, s.roll_number, hs.status, hs.updated_at FROM portal_students s "
      + "LEFT JOIN homework_status hs ON hs.student_id = s.id AND hs.homework_id = ? WHERE s.class_name = ? ORDER BY s.roll_number, s.name",
    [homeworkId, row.class_name]
  );
  const date = dateText(row.homework_date);
  return {
    homework: { id: row.id, className: row.class_name, title: row.title, date, dueDate: dateText(row.due_date) || nextDay(date) },
    students: studentRows.map((student) => ({
      id: student.id,
      name: student.name,
      rollNumber: student.roll_number || "",
      status: student.status || null,
      answeredAt: student.updated_at || null,
    })),
  };
}

// For the 8 PM reminder: each child with homework posted today or due
// tomorrow that their parents have not marked done, with both parents'
// mobile numbers. [{ studentId, name, parentMobiles, homework: [{ id, title }] }]
async function pendingForTonight(pool, today) {
  const tomorrow = nextDay(today);
  const [rows] = await pool.query(
    "SELECT h.id, h.title, h.class_name, s.id AS student_id, s.name, s.parent_mobile, s.parent_mobile_2 "
      + "FROM homework h JOIN portal_students s ON s.class_name = h.class_name "
      + "LEFT JOIN homework_status hs ON hs.homework_id = h.id AND hs.student_id = s.id "
      + "WHERE (h.homework_date = ? OR COALESCE(h.due_date, DATE_ADD(h.homework_date, INTERVAL 1 DAY)) = ?) "
      + "AND (hs.status IS NULL OR hs.status <> 'done') ORDER BY s.name, h.created_at",
    [today, tomorrow]
  );
  const children = new Map();
  for (const row of rows) {
    if (!children.has(row.student_id)) {
      children.set(row.student_id, {
        studentId: row.student_id,
        name: row.name,
        parentMobiles: [row.parent_mobile, row.parent_mobile_2].filter(Boolean),
        homework: [],
      });
    }
    children.get(row.student_id).homework.push({ id: row.id, title: row.title });
  }
  return [...children.values()].filter((child) => child.parentMobiles.length);
}
// { buffer, contentType } for a photo the user may see.
async function readFile(pool, user, fileId) {
  if (!UUID.test(String(fileId))) throw new NotFoundError("Photo not found");
  const [rows] = await pool.query(
    "SELECT f.file_name, h.class_name FROM homework_files f JOIN homework h ON h.id = f.homework_id WHERE f.id = ? LIMIT 1",
    [fileId]
  );
  if (!rows[0]) throw new NotFoundError("Photo not found");
  if (!isAdmin(user) && !(await visibleClasses(pool, user)).has(rows[0].class_name)) throw new NotFoundError("Photo not found");
  const buffer = await fs.readFile(path.join(homeworkDir(), path.basename(rows[0].file_name)));
  return { buffer, contentType: "image/jpeg" };
}

async function remove(pool, user, homeworkId) {
  if (!UUID.test(String(homeworkId))) throw new NotFoundError("Homework not found");
  const [rows] = await pool.query("SELECT class_name, created_by FROM homework WHERE id = ? LIMIT 1", [homeworkId]);
  const row = rows[0];
  const allowed = row && (isAdmin(user) || row.created_by === user.id || (isTeacher(user) && user.assigned_class === row.class_name));
  if (!allowed) throw new NotFoundError("Homework not found");
  const [files] = await pool.query("SELECT file_name FROM homework_files WHERE homework_id = ?", [homeworkId]);
  await pool.query("DELETE FROM homework WHERE id = ?", [homeworkId]);
  await Promise.all(files.map((file) => fs.rm(path.join(homeworkDir(), path.basename(file.file_name)), { force: true })));
  return { deleted: true };
}

module.exports = { NotFoundError, MAX_IMAGES, STATUSES, uploadsRoot, visibleClasses, nextDay, dateText, create, list, setStatus, classStatus, pendingForTonight, readFile, remove };
