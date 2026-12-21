// Staff-portal students stored in MySQL (table portal_students, see
// db/migrations/001_portal_students.sql). Each row holds the portal's student
// record as JSON.

const { normalizeMobile } = require("./staff");

const ADMIN_ROLES = ["superadmin", "admin"];
const TEACHER_ROLES = ["teacher", "assistant_teacher"];
const READ_ROLES = [...ADMIN_ROLES, ...TEACHER_ROLES];

const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;
const MAX_BATCH = 2000;
const MAX_RECORD_BYTES = 64 * 1024;
// Fee details are for the office only; teachers get the rest of the record.
const FEE_FIELDS = ["feeSlots", "totalFees", "totalPaid", "pendingFees"];

class ValidationError extends Error {}

const isAdmin = (user) => ADMIN_ROLES.includes(user?.role);
const isTeacher = (user) => TEACHER_ROLES.includes(user?.role);

const parseData = (value) => (typeof value === "string" ? JSON.parse(value) : value);

const withoutFees = (record) => {
  const copy = { ...record };
  for (const field of FEE_FIELDS) delete copy[field];
  return copy;
};

const text = (value, max) => (value === undefined || value === null ? "" : String(value)).trim().slice(0, max);

function validateStudent(record, index) {
  const where = `Student ${index + 1}`;
  if (!record || typeof record !== "object" || Array.isArray(record)) throw new ValidationError(`${where} must be an object`);
  if (typeof record.id !== "string" || !ID_PATTERN.test(record.id)) throw new ValidationError(`${where} has an invalid id`);
  if (typeof record.name !== "string" || !record.name.trim()) throw new ValidationError(`${where} needs a name`);
  if (record.name.length > 200) throw new ValidationError(`${where} has a name longer than 200 characters`);
  if (record.className !== undefined && typeof record.className !== "string") throw new ValidationError(`${where} has an invalid class`);
  const json = JSON.stringify(record);
  if (Buffer.byteLength(json) > MAX_RECORD_BYTES) throw new ValidationError(`${where} is too large`);
  return json;
}

// Admins get every student; teachers only those in their assigned class,
// without fee details; anyone else gets nothing.
async function listStudents(pool, user) {
  if (isAdmin(user)) {
    const [rows] = await pool.query("SELECT data FROM portal_students ORDER BY class_name, roll_number, name");
    return rows.map((row) => parseData(row.data));
  }
  if (isTeacher(user)) {
    if (!user.assigned_class) return [];
    const [rows] = await pool.query(
      "SELECT data FROM portal_students WHERE class_name = ? ORDER BY roll_number, name",
      [user.assigned_class]
    );
    return rows.map((row) => withoutFees(parseData(row.data)));
  }
  return [];
}

// Saves new or changed students and removes deleted ones in one transaction.
// payload: { upsert: [studentRecord, ...], delete: [id, ...] }
async function applyBatch(pool, user, payload) {
  if (!isAdmin(user)) throw new ValidationError("Only an administrator can change students");
  const upserts = payload?.upsert ?? [];
  const deletes = payload?.delete ?? [];
  if (!Array.isArray(upserts) || !Array.isArray(deletes)) throw new ValidationError("upsert and delete must be lists");
  if (upserts.length + deletes.length > MAX_BATCH) throw new ValidationError(`At most ${MAX_BATCH} changes per request`);
  const rows = upserts.map((record, index) => [
    record?.id,
    text(record?.className, 40),
    text(record?.name, 200),
    text(record?.rollNumber, 40),
    normalizeMobile(record?.parentsMobile),
    validateStudent(record, index),
  ]);
  for (const id of deletes) {
    if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new ValidationError("A deleted student has an invalid id");
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const [id, className, name, rollNumber, parentMobile, json] of rows) {
      await connection.query(
        "INSERT INTO portal_students (id, class_name, name, roll_number, parent_mobile, data, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?) "
          + "ON DUPLICATE KEY UPDATE class_name = VALUES(class_name), name = VALUES(name), roll_number = VALUES(roll_number), parent_mobile = VALUES(parent_mobile), data = VALUES(data), updated_by = VALUES(updated_by)",
        [id, className, name, rollNumber, parentMobile, json, user.id]
      );
    }
    if (deletes.length) {
      await connection.query("DELETE FROM portal_students WHERE id IN (?)", [deletes]);
    }
    await connection.commit();
    return { saved: rows.length, deleted: deletes.length };
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

// Fills parent_mobile for students saved before migration 003. Runs at start.
async function backfillParentMobiles(pool) {
  const [rows] = await pool.query("SELECT id, data FROM portal_students WHERE parent_mobile IS NULL");
  let filled = 0;
  for (const row of rows) {
    const mobile = normalizeMobile(parseData(row.data)?.parentsMobile);
    if (!mobile) continue;
    await pool.query("UPDATE portal_students SET parent_mobile = ? WHERE id = ? AND parent_mobile IS NULL", [mobile, row.id]);
    filled += 1;
  }
  return filled;
}

// Students whose parent mobile number is the given user's.
async function childrenOf(pool, user) {
  if (!user?.mobile) return [];
  const [rows] = await pool.query(
    "SELECT data FROM portal_students WHERE parent_mobile = ? ORDER BY name",
    [user.mobile]
  );
  return rows.map((row) => parseData(row.data));
}

// One student by id, or null.
async function getStudent(pool, id) {
  if (typeof id !== "string" || !ID_PATTERN.test(id)) return null;
  const [rows] = await pool.query("SELECT data, parent_mobile FROM portal_students WHERE id = ? LIMIT 1", [id]);
  return rows[0] ? { ...parseData(rows[0].data), parentMobileNormalized: rows[0].parent_mobile } : null;
}

module.exports = {
  ADMIN_ROLES,
  TEACHER_ROLES,
  READ_ROLES,
  FEE_FIELDS,
  ValidationError,
  withoutFees,
  listStudents,
  applyBatch,
  backfillParentMobiles,
  childrenOf,
  getStudent,
};
