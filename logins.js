// App logins for the office in the mobile app ("App logins"): every parent
// and staff member who can sign in to the Vellora app, whether a password has
// been issued and used, and new temporary passwords for staff (parents get
// theirs from parents.issuePassword). Passwords are only ever returned once,
// when issued, and stored as a hash.
const passwords = require("./password");
const { normalizeMobile } = require("./staff");
const { generatePassword } = require("./parents");
const students = require("./students");

const { ValidationError } = students;
const OFFICE_ROLES = ["superadmin", "admin", "principal"];
const ID_PATTERN = /^[A-Za-z0-9_.:-]{1,64}$/;

class NotFoundError extends Error {}

const assertOffice = (user) => {
  if (!OFFICE_ROLES.includes(user?.role)) throw new ValidationError("Only the principal and the office can manage app logins");
};
const parseData = (value) => (typeof value === "string" ? JSON.parse(value) : value);

// "none": no login yet; "issued": a temporary password not yet changed;
// "set": they chose their own; "off": switched off.
function loginStatus(row) {
  if (!row || !row.password_hash || row.password_hash === "!") return "none";
  if (!row.is_active) return "off";
  return row.must_change_password ? "issued" : "set";
}

// Parents (one entry per mobile number, with all their children) and staff.
async function list(pool, user) {
  assertOffice(user);
  const [studentRows] = await pool.query("SELECT data FROM portal_students ORDER BY name");
  const [parentRows] = await pool.query(
    "SELECT mobile, full_name, role, is_active, must_change_password, password_hash, last_login_at FROM users WHERE mobile IS NOT NULL"
  );
  const accounts = new Map(parentRows.map((row) => [row.mobile, row]));

  const byMobile = new Map();
  for (const row of studentRows) {
    const student = parseData(row.data);
    for (const which of [1, 2]) {
      const mobile = normalizeMobile(which === 1 ? student.parentsMobile : student.parent2Mobile);
      if (!mobile) continue;
      const name = String((which === 1 ? student.parentName : student.parent2Name) || "").trim();
      let entry = byMobile.get(mobile);
      if (!entry) {
        const account = accounts.get(mobile);
        entry = {
          mobile,
          name,
          children: [],
          // Issuing a password needs one of the children and which parent it is.
          studentId: student.id,
          parent: which,
          status: account && account.role !== "parent" ? "staff" : loginStatus(account),
          lastLoginAt: account?.last_login_at || null,
        };
        byMobile.set(mobile, entry);
      }
      if (!entry.name && name) entry.name = name;
      entry.children.push({ id: student.id, name: student.name, className: student.className || "" });
    }
  }

  const [staffRows] = await pool.query(
    "SELECT ps.id, ps.name, ps.data, u.id AS user_id, u.mobile, u.is_active, u.must_change_password, u.password_hash, u.last_login_at, u.role, u.marketing_access "
      + "FROM portal_staff ps LEFT JOIN users u ON u.id = ps.user_id ORDER BY ps.name"
  );
  const staff = staffRows.map((row) => {
    const data = parseData(row.data) || {};
    return {
      id: row.id,
      name: row.name || data.name || "",
      designation: data.designation || "",
      assignedClass: data.assignedClass || "",
      mobile: row.mobile || null,
      // Without a mobile number on the account there is no app login to give.
      status: row.mobile ? loginStatus(row) : "nomobile",
      lastLoginAt: row.last_login_at || null,
      self: row.user_id === user.id,
      // Marketing in the app: always for the principal, else if allowed.
      marketing: OFFICE_ROLES.includes(row.role) ? "always" : Boolean(row.marketing_access),
    };
  });

  const parents = [...byMobile.values()].sort((a, b) => (a.name || a.children[0].name).localeCompare(b.name || b.children[0].name));
  return { parents, staff };
}

// A new temporary password for a staff member's app login. They are signed
// out everywhere and choose their own password at their next sign-in.
async function issueStaffPassword(pool, user, staffId) {
  assertOffice(user);
  if (typeof staffId !== "string" || !ID_PATTERN.test(staffId)) throw new NotFoundError("Staff member not found");
  const [rows] = await pool.query(
    "SELECT ps.name, u.id, u.mobile, u.role, u.is_active FROM portal_staff ps LEFT JOIN users u ON u.id = ps.user_id WHERE ps.id = ? LIMIT 1",
    [staffId]
  );
  const row = rows[0];
  if (!row) throw new NotFoundError("Staff member not found");
  if (!row.id || !row.mobile) {
    throw new ValidationError(`${row.name} has no app login: add a valid 10-digit mobile number to their staff details (one no other account uses) first`);
  }
  if (row.id === user.id) throw new ValidationError("To change your own password, use Change password in your profile");
  if (!["teacher", "assistant_teacher", "staff", "principal"].includes(row.role)) {
    throw new ValidationError(`${row.name}'s login is an administrator account; change it from the website`);
  }
  if (!row.is_active) throw new ValidationError(`${row.name}'s app login is switched off (their status is not Active), so a password would not work`);
  const password = generatePassword();
  const hash = await passwords.hashPassword(password);
  await pool.query("UPDATE users SET password_hash = ?, must_change_password = TRUE WHERE id = ?", [hash, row.id]);
  await pool.query("DELETE FROM sessions WHERE user_id = ?", [row.id]);
  return { name: row.name, mobile: row.mobile, password };
}

// Lets a staff member (e.g. the marketing teacher) use Marketing in the app,
// or stops it.
async function setMarketingAccess(pool, user, staffId, allowed) {
  assertOffice(user);
  if (typeof staffId !== "string" || !ID_PATTERN.test(staffId)) throw new NotFoundError("Staff member not found");
  const [rows] = await pool.query(
    "SELECT ps.name, u.id, u.role FROM portal_staff ps LEFT JOIN users u ON u.id = ps.user_id WHERE ps.id = ? LIMIT 1",
    [staffId]
  );
  const row = rows[0];
  if (!row) throw new NotFoundError("Staff member not found");
  if (!row.id) throw new ValidationError(`${row.name} has no app login yet: add their mobile number in their staff details first`);
  if (OFFICE_ROLES.includes(row.role)) throw new ValidationError(`${row.name} can always use Marketing`);
  await pool.query("UPDATE users SET marketing_access = ? WHERE id = ?", [Boolean(allowed), row.id]);
  return { name: row.name, marketing: Boolean(allowed) };
}

module.exports = { NotFoundError, loginStatus, list, issueStaffPassword, setMarketingAccess };
