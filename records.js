// Staff-portal record collections stored in MySQL (table portal_records,
// migration 003): attendance, leaves, holidays, fee receipts and accounts.
// The portal syncs each collection like students (list + diff batch); the
// mobile app reads and adds a person's own records through the helpers below.
const { ValidationError } = require("./students");

const ADMIN_ROLES = ["superadmin", "admin", "principal"];
const COLLECTIONS = ["attendance", "leaves", "holidays", "receipts", "expenses", "rents", "otherAccounts"];
const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,80}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_BATCH = 5000;
const MAX_RECORD_BYTES = 32 * 1024;

const isAdmin = (user) => ADMIN_ROLES.includes(user?.role);
const parseData = (value) => (typeof value === "string" ? JSON.parse(value) : value);
const validDate = (value) => (typeof value === "string" && DATE_PATTERN.test(value) && !Number.isNaN(Date.parse(value)) ? value : null);
const shortId = (value) => (typeof value === "string" && value.length <= 64 ? value : null);

// Columns copied out of a record for lookups.
function indexFields(collection, record) {
  return {
    staffId: ["attendance", "leaves"].includes(collection) ? shortId(record.entityId) : collection === "expenses" ? shortId(record.staffId) : null,
    studentId: collection === "receipts" ? shortId(record.studentId) : null,
    date: validDate(record.date) || validDate(record.startDate) || validDate(record.paidDate) || (validDate(`${record.month}-01`) ?? null),
  };
}

function assertCollection(collection) {
  if (!COLLECTIONS.includes(collection)) throw new ValidationError("Unknown collection");
}

async function list(pool, user, collection) {
  assertCollection(collection);
  if (!isAdmin(user)) return [];
  const [rows] = await pool.query("SELECT data FROM portal_records WHERE collection = ? ORDER BY record_date DESC, id", [collection]);
  return rows.map((row) => parseData(row.data));
}

// Saves records with one statement per record; the caller holds the
// connection (and transaction) or passes the pool.
async function upsertRecord(db, collection, record, userId) {
  const json = JSON.stringify(record);
  if (Buffer.byteLength(json) > MAX_RECORD_BYTES) throw new ValidationError("A record is too large");
  const { staffId, studentId, date } = indexFields(collection, record);
  await db.query(
    "INSERT INTO portal_records (collection, id, staff_id, student_id, record_date, data, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?) "
      + "ON DUPLICATE KEY UPDATE staff_id = VALUES(staff_id), student_id = VALUES(student_id), record_date = VALUES(record_date), data = VALUES(data), updated_by = VALUES(updated_by)",
    [collection, record.id, staffId, studentId, date, json, userId]
  );
}

// payload: { upsert: [record], delete: [id] }
async function applyBatch(pool, user, collection, payload) {
  assertCollection(collection);
  if (!isAdmin(user)) throw new ValidationError("Only an administrator can change these records");
  const upserts = payload?.upsert ?? [];
  const deletes = payload?.delete ?? [];
  if (!Array.isArray(upserts) || !Array.isArray(deletes)) throw new ValidationError("upsert and delete must be lists");
  if (upserts.length + deletes.length > MAX_BATCH) throw new ValidationError(`At most ${MAX_BATCH} changes per request`);
  for (const record of upserts) {
    if (!record || typeof record !== "object" || Array.isArray(record)) throw new ValidationError("Each record must be an object");
    if (typeof record.id !== "string" || !ID_PATTERN.test(record.id)) throw new ValidationError("A record has an invalid id");
    if (Buffer.byteLength(JSON.stringify(record)) > MAX_RECORD_BYTES) throw new ValidationError("A record is too large");
  }
  for (const id of deletes) {
    if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new ValidationError("A deleted record has an invalid id");
  }
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const record of upserts) await upsertRecord(connection, collection, record, user.id);
    if (deletes.length) await connection.query("DELETE FROM portal_records WHERE collection = ? AND id IN (?)", [collection, deletes]);
    await connection.commit();
    return { saved: upserts.length, deleted: deletes.length };
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

// A staff member's own records in a collection, optionally from a date on.
async function forStaff(pool, collection, staffId, { from = null, to = null } = {}) {
  const conditions = ["collection = ?", "staff_id = ?"];
  const params = [collection, staffId];
  if (from) { conditions.push("record_date >= ?"); params.push(from); }
  if (to) { conditions.push("record_date <= ?"); params.push(to); }
  const [rows] = await pool.query(`SELECT data FROM portal_records WHERE ${conditions.join(" AND ")} ORDER BY record_date DESC, id`, params);
  return rows.map((row) => parseData(row.data));
}

async function forStudent(pool, collection, studentId) {
  const [rows] = await pool.query(
    "SELECT data FROM portal_records WHERE collection = ? AND student_id = ? ORDER BY record_date DESC, id",
    [collection, studentId]
  );
  return rows.map((row) => parseData(row.data));
}

async function getRecord(pool, collection, id) {
  const [rows] = await pool.query("SELECT data FROM portal_records WHERE collection = ? AND id = ? LIMIT 1", [collection, id]);
  return rows[0] ? parseData(rows[0].data) : null;
}

async function deleteRecord(pool, collection, id) {
  await pool.query("DELETE FROM portal_records WHERE collection = ? AND id = ?", [collection, id]);
}

async function all(pool, collection) {
  const [rows] = await pool.query("SELECT data FROM portal_records WHERE collection = ? ORDER BY record_date, id", [collection]);
  return rows.map((row) => parseData(row.data));
}

module.exports = {
  COLLECTIONS,
  ADMIN_ROLES,
  indexFields,
  list,
  applyBatch,
  upsertRecord,
  forStaff,
  forStudent,
  getRecord,
  deleteRecord,
  all,
};
