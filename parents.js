// Parents in the mobile app. A parent signs in with either mobile number on
// their child's student record (parentsMobile or parent2Mobile) and sees every
// child with that number: fees and receipts from the office, homework and the
// progress card.
// The office issues the parent's first password from the Students roster.
const crypto = require("node:crypto");
const passwords = require("./password");
const records = require("./records");
const marks = require("./marks");
const students = require("./students");
const fees = require("./fees");
const studentAttendance = require("./student-attendance");
const { normalizeMobile } = require("./staff");

const { ValidationError } = students;
const ADMIN_ROLES = ["superadmin", "admin", "principal"];
const PASSWORD_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

class NotFoundError extends Error {}

const money = (value) => Math.round(Number(value) || 0);

// dueDates: the school's due date per slot (fees.dueDates), used for slots
// without one of their own.
const feeSummary = (student, dueDates = {}) => {
  const slots = Object.entries(student.feeSlots || {}).map(([key, slot]) => ({
    key,
    name: slot?.name || key,
    amount: money(slot?.amount),
    paidAmount: money(slot?.paidAmount),
    status: slot?.status || (money(slot?.paidAmount) >= money(slot?.amount) && money(slot?.amount) > 0 ? "Paid" : money(slot?.paidAmount) > 0 ? "Partial" : "Pending"),
    dueDate: slot?.dueDate || dueDates[key] || null,
    paidDate: slot?.paidDate || null,
    receiptNumber: slot?.receiptNumber || null,
  }));
  const total = slots.reduce((sum, slot) => sum + slot.amount, 0);
  const paid = slots.reduce((sum, slot) => sum + Math.min(slot.amount, slot.paidAmount), 0);
  return { slots, total, paid, pending: Math.max(0, total - paid) };
};

const childView = (student) => ({
  id: student.id,
  name: student.name,
  className: student.className || "",
  rollNumber: student.rollNumber || "",
  dob: student.dob || "",
  photoUrl: student.photoUrl || null,
});

async function children(pool, user) {
  const list = await students.childrenOf(pool, user);
  return {
    children: list.map((student) => {
      const fees = feeSummary(student);
      return { ...childView(student), fees: { total: fees.total, paid: fees.paid, pending: fees.pending } };
    }),
  };
}

// The student if it is one of the user's children, else NotFoundError.
async function ownChild(pool, user, studentId) {
  const student = await students.getStudent(pool, studentId);
  if (!student || !user?.mobile || !student.parentMobiles.includes(user.mobile)) throw new NotFoundError("Child not found");
  return student;
}

const receiptView = (receipt) => ({
  id: receipt.id,
  receiptNumber: receipt.receiptNumber || "",
  slotName: receipt.slotName || receipt.slotKey || "",
  amountPaid: money(receipt.amountPaid),
  paidDate: receipt.paidDate || null,
  paymentMode: receipt.paymentMode || "",
});

// The school's UPI details for "Pay" in the app (SCHOOL_UPI_ID / SCHOOL_UPI_NAME
// in .env), or null when not set or not a valid UPI ID.
const UPI_ID_PATTERN = /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9]{1,63}$/;
function upiPayee(env = process.env) {
  const upiId = String(env.SCHOOL_UPI_ID || "").trim();
  if (!UPI_ID_PATTERN.test(upiId)) return null;
  const payeeName = String(env.SCHOOL_UPI_NAME || "Vellora Preschool").replace(/[^A-Za-z0-9 .&'-]/g, "").trim().slice(0, 50) || "Vellora Preschool";
  return { upiId, payeeName };
}

async function childDetail(pool, user, studentId) {
  const student = await ownChild(pool, user, studentId);
  const receipts = await records.forStudent(pool, "receipts", student.id);
  return {
    child: childView(student),
    fees: feeSummary(student, await fees.dueDates(pool)),
    receipts: receipts.map(receiptView),
    progress: await marks.progressCard(pool, student.id),
    attendance: await studentAttendance.forChild(pool, student.id),
    payment: upiPayee(),
  };
}

async function receiptData(pool, user, studentId, receiptId) {
  const student = await ownChild(pool, user, studentId);
  const receipt = typeof receiptId === "string" ? await records.getRecord(pool, "receipts", receiptId) : null;
  if (!receipt || receipt.studentId !== student.id) throw new NotFoundError("Receipt not found");
  return { student, receipt };
}

const generatePassword = () => {
  const bytes = crypto.randomBytes(12);
  return `Vel@${Array.from(bytes, (byte) => PASSWORD_ALPHABET[byte % PASSWORD_ALPHABET.length]).join("")}`;
};

// Issues a new temporary app password for a parent of a student (body.parent:
// 1 = parentsMobile, 2 = parent2Mobile), creating the parent's account if
// needed. Returns { mobile, password, created }.
async function issuePassword(pool, user, body) {
  if (!ADMIN_ROLES.includes(user?.role)) throw new ValidationError("Only an administrator can issue parent passwords");
  const which = body?.parent === undefined ? 1 : Number(body.parent);
  if (which !== 1 && which !== 2) throw new ValidationError("parent must be 1 or 2");
  const student = await students.getStudent(pool, body?.studentId);
  if (!student) throw new ValidationError("Student not found. Wait a moment for the roster to save, then try again.");
  const mobile = normalizeMobile(which === 1 ? student.parentsMobile : student.parent2Mobile);
  const label = which === 1 ? "parent" : "second parent";
  if (!mobile) throw new ValidationError(`${student.name} has no valid 10-digit ${label} mobile number`);
  const parentName = String((which === 1 ? student.parentName : student.parent2Name) || "").trim();
  const password = generatePassword();
  const hash = await passwords.hashPassword(password);
  const [existing] = await pool.query("SELECT id, role, full_name FROM users WHERE mobile = ? LIMIT 1", [mobile]);
  const account = existing[0];
  if (account && account.role !== "parent") {
    throw new ValidationError(`${mobile} is also the app login of ${account.full_name} (staff). They can sign in with their staff password and will see their children there.`);
  }
  if (account) {
    await pool.query("UPDATE users SET password_hash = ?, must_change_password = TRUE, is_active = TRUE WHERE id = ?", [hash, account.id]);
    await pool.query("DELETE FROM sessions WHERE user_id = ?", [account.id]);
  } else {
    await pool.query(
      "INSERT INTO users (id, email, password_hash, must_change_password, full_name, mobile, role, is_active) VALUES (?, NULL, ?, TRUE, ?, ?, 'parent', TRUE)",
      [crypto.randomUUID(), hash, (parentName || `Parent of ${student.name}`).slice(0, 140), mobile]
    );
  }
  return { mobile, password, created: !account };
}

// Parent app logins by mobile number, for the office's student cards (admin).
// Never includes passwords: only whether one was issued and whether the parent
// has since chosen their own.
async function accounts(pool, user) {
  if (!ADMIN_ROLES.includes(user?.role)) throw new ValidationError("Only an administrator can see parent logins");
  const [rows] = await pool.query(
    "SELECT mobile, is_active, must_change_password, last_login_at FROM users WHERE role = 'parent' AND mobile IS NOT NULL"
  );
  const result = {};
  for (const row of rows) {
    result[row.mobile] = {
      active: Boolean(row.is_active),
      mustChangePassword: Boolean(row.must_change_password),
      lastLoginAt: row.last_login_at || null,
    };
  }
  return { accounts: result };
}

module.exports = { accounts, NotFoundError, feeSummary, children, ownChild, childDetail, receiptData, issuePassword, generatePassword, upiPayee };
