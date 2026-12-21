// Staff-portal staff records stored in MySQL (table portal_staff, migration
// 002), each linked to a mobile-app login account in users. The record JSON
// never contains a password: passwords the administrator issues arrive
// separately (payload.credentials) and are stored only as a hash.
const crypto = require("node:crypto");
const passwords = require("./password");

const ADMIN_ROLES = ["superadmin", "admin", "principal"];
const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;
const MAX_BATCH = 500;
const MAX_RECORD_BYTES = 64 * 1024;
const MIN_ISSUED_PASSWORD = 8;
// Keys the server adds to records it returns, or that must never be stored.
const UNSTORED_KEYS = ["password", "account"];
const INACTIVE_STATUSES = ["inactive", "resigned", "terminated", "left"];

class ValidationError extends Error {}

const isAdmin = (user) => ADMIN_ROLES.includes(user?.role);
const parseData = (value) => (typeof value === "string" ? JSON.parse(value) : value);
const text = (value, max) => (value === undefined || value === null ? "" : String(value)).trim().slice(0, max);

// 10-digit Indian mobile number, or null. Accepts spaces, dashes, +91, 0.
function normalizeMobile(value) {
  let digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

const stripUnstored = (record) => {
  const copy = { ...record };
  for (const key of UNSTORED_KEYS) delete copy[key];
  return copy;
};

// The principal (designation "Principal", also spelled "Principle") gets the
// office's access in the mobile app.
const isPrincipalDesignation = (designation) => /princip/i.test(text(designation, 80));

const accountRole = (record, currentRole) => {
  if (isPrincipalDesignation(record.designation)) return "principal";
  if (!text(record.assignedClass, 40)) return "staff";
  return currentRole === "assistant_teacher" ? "assistant_teacher" : "teacher";
};

const isActiveStatus = (status) => !INACTIVE_STATUSES.includes(text(status, 40).toLowerCase());

// Staff list for administrators, each record with read-only login details.
async function listStaff(pool, user) {
  if (!isAdmin(user)) return [];
  const [rows] = await pool.query(
    "SELECT ps.data, u.mobile, u.is_active, u.must_change_password, u.password_hash, u.last_login_at "
      + "FROM portal_staff ps LEFT JOIN users u ON u.id = ps.user_id ORDER BY ps.name"
  );
  return rows.map((row) => ({
    ...parseData(row.data),
    account: {
      mobile: row.mobile || null,
      active: Boolean(row.is_active),
      passwordIssued: Boolean(row.password_hash && row.password_hash !== "!"),
      mustChangePassword: Boolean(row.must_change_password),
      lastLoginAt: row.last_login_at || null,
    },
  }));
}

function validateRecord(record, index) {
  const where = `Staff member ${index + 1}`;
  if (!record || typeof record !== "object" || Array.isArray(record)) throw new ValidationError(`${where} must be an object`);
  if (typeof record.id !== "string" || !ID_PATTERN.test(record.id)) throw new ValidationError(`${where} has an invalid id`);
  if (typeof record.name !== "string" || !record.name.trim()) throw new ValidationError(`${where} needs a name`);
  const mobile = normalizeMobile(record.mobile);
  const stored = stripUnstored(record);
  const json = JSON.stringify(stored);
  if (Buffer.byteLength(json) > MAX_RECORD_BYTES) throw new ValidationError(`${where} is too large`);
  return { record, mobile, json };
}

// payload: { upsert: [staffRecord], delete: [id], credentials: [{ id, password }] }
async function applyBatch(pool, user, payload) {
  if (!isAdmin(user)) throw new ValidationError("Only an administrator can change staff");
  const upserts = payload?.upsert ?? [];
  const deletes = payload?.delete ?? [];
  const credentials = payload?.credentials ?? [];
  if (![upserts, deletes, credentials].every(Array.isArray)) throw new ValidationError("upsert, delete and credentials must be lists");
  if (upserts.length + deletes.length + credentials.length > MAX_BATCH) throw new ValidationError(`At most ${MAX_BATCH} changes per request`);

  // A staff member without a valid, unique mobile number is still saved, but
  // gets no app login until the number is fixed; the response says why.
  const warnings = [];
  const items = upserts.map(validateRecord);
  const mobiles = new Map();
  for (const item of items) {
    const name = item.record.name.trim();
    if (!item.mobile) {
      warnings.push(`${name}: no valid 10-digit mobile number, so no app login`);
    } else if (mobiles.has(item.mobile)) {
      warnings.push(`${name}: same mobile number as ${mobiles.get(item.mobile)}, so no app login`);
      item.mobile = null;
    } else {
      mobiles.set(item.mobile, name);
    }
  }
  for (const id of deletes) {
    if (typeof id !== "string" || !ID_PATTERN.test(id)) throw new ValidationError("A removed staff member has an invalid id");
  }
  const issued = [];
  for (const entry of credentials) {
    if (typeof entry?.id !== "string" || !ID_PATTERN.test(entry.id)) throw new ValidationError("A password was sent for an invalid staff id");
    const password = String(entry.password ?? "");
    if (password.length < MIN_ISSUED_PASSWORD || password.length > passwords.MAX_PASSWORD_LENGTH) {
      throw new ValidationError(`Passwords must be ${MIN_ISSUED_PASSWORD} to ${passwords.MAX_PASSWORD_LENGTH} characters`);
    }
    issued.push({ id: entry.id, hash: await passwords.hashPassword(password) });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const { record, mobile, json } of items) {
      const [existing] = await connection.query(
        "SELECT ps.user_id, u.role FROM portal_staff ps LEFT JOIN users u ON u.id = ps.user_id WHERE ps.id = ? FOR UPDATE",
        [record.id]
      );
      let userId = existing[0]?.user_id || null;
      const linkedNew = !userId;
      if (linkedNew) userId = crypto.randomUUID();
      const writeUser = (number) => {
        // No usable number: the account stays, switched off, so the link and
        // any issued password survive until the number is corrected.
        const active = Boolean(number) && isActiveStatus(record.status);
        const fields = [text(record.name, 150), number, accountRole(record, existing[0]?.role), text(record.assignedClass, 40) || null, active];
        return (linkedNew
          ? connection.query(
            "INSERT INTO users (id, email, password_hash, must_change_password, full_name, mobile, role, assigned_class, is_active) VALUES (?, NULL, '!', TRUE, ?, ?, ?, ?, ?)",
            [userId, ...fields]
          )
          : connection.query(
            "UPDATE users SET full_name = ?, mobile = ?, role = ?, assigned_class = ?, is_active = ? WHERE id = ?",
            [...fields, userId]
          )).then(() => active);
      };
      let active;
      try {
        active = await writeUser(mobile);
      } catch (error) {
        // InnoDB undoes only the failed statement, so the transaction goes on.
        if (error.code !== "ER_DUP_ENTRY" || !mobile) throw error;
        warnings.push(`${record.name.trim()}: mobile number ${mobile} belongs to another account, so no app login`);
        active = await writeUser(null);
      }
      if (!active && !linkedNew) await connection.query("DELETE FROM sessions WHERE user_id = ?", [userId]);
      await connection.query(
        "INSERT INTO portal_staff (id, user_id, name, emp_id, data, updated_by) VALUES (?, ?, ?, ?, ?, ?) "
          + "ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), name = VALUES(name), emp_id = VALUES(emp_id), data = VALUES(data), updated_by = VALUES(updated_by)",
        [record.id, userId, text(record.name, 200), text(record.empId, 40), json, user.id]
      );
    }

    for (const { id, hash } of issued) {
      const [rows] = await connection.query("SELECT user_id FROM portal_staff WHERE id = ?", [id]);
      if (!rows[0]?.user_id) throw new ValidationError("A password was sent for a staff member who does not exist");
      await connection.query("UPDATE users SET password_hash = ?, must_change_password = TRUE WHERE id = ?", [hash, rows[0].user_id]);
      await connection.query("DELETE FROM sessions WHERE user_id = ?", [rows[0].user_id]);
    }

    if (deletes.length) {
      const [rows] = await connection.query("SELECT user_id FROM portal_staff WHERE id IN (?)", [deletes]);
      const userIds = rows.map((row) => row.user_id).filter(Boolean);
      if (userIds.length) {
        await connection.query("UPDATE users SET is_active = FALSE, mobile = NULL WHERE id IN (?)", [userIds]);
        await connection.query("DELETE FROM sessions WHERE user_id IN (?)", [userIds]);
      }
      await connection.query("DELETE FROM portal_staff WHERE id IN (?)", [deletes]);
    }

    await connection.commit();
    return { saved: items.length, deleted: deletes.length, passwordsIssued: issued.length, warnings };
  } catch (error) {
    await connection.rollback().catch(() => {});
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = {
  ADMIN_ROLES,
  ValidationError,
  normalizeMobile,
  accountRole,
  isPrincipalDesignation,
  listStaff,
  applyBatch,
};
